#ifdef HAVE_CONFIG_H
#include "config.h"
#endif
#include "php.h"
#include "php_ini.h"
#include "SAPI.h"
#include "ext/json/php_json.h"
#if PHP_VERSION_ID >= 80400
#include "ext/random/php_random_csprng.h"
#else
#include "ext/random/php_random.h"
#endif
#include "ext/standard/info.h"
#include "zend_fibers.h"
#include "zend_observer.h"
#include "zend_smart_str.h"
#include <errno.h>
#include <fcntl.h>
#include <inttypes.h>
#include <pthread.h>
#include <signal.h>
#include <stdatomic.h>
#include <sys/stat.h>
#include <time.h>
#include <unistd.h>

#define TURBOFIRE_VERSION "0.1.0"
#define TF_REALLOC(pointer, size) perealloc(pointer, size, 1)
#include "engine.h"

#define TF_DEFAULT_FOLDER "/tmp/turbofire"
#define TF_SAMPLE_INTERVAL 1000000
#define TF_SAMPLE_DEPTH 1024

typedef enum { TF_OFF, TF_TRACE, TF_SAMPLE } tf_mode;

typedef struct {
	zend_string *name;
	zend_string *class_name;
	zend_string *file;
	uint32_t line;
} tf_function;

typedef struct {
	pthread_t thread;
	pid_t pid;
	zend_atomic_bool *interrupt;
	atomic_bool due, stop;
} tf_sampler;

ZEND_BEGIN_MODULE_GLOBALS(turbofire)
	bool active;
	bool sampling;
	bool resident;
	bool awaiting_request;
	char *output_dir;
	char *token;
	zend_long max_nodes;
	HashTable function_index;
	tf_function *functions;
	uint32_t function_count, function_capacity;
	tf_tree tree;
	tf_stack main_stack;
	HashTable fiber_stacks;
	tf_sample started;
	tf_sampler sampler;
	zend_string *label;
ZEND_END_MODULE_GLOBALS(turbofire)

ZEND_DECLARE_MODULE_GLOBALS(turbofire)
#define TF(v) ZEND_MODULE_GLOBALS_ACCESSOR(turbofire, v)
#define TF_GLOBALS() ZEND_MODULE_GLOBALS_BULK(turbofire)
#if defined(ZTS) && defined(COMPILE_DL_TURBOFIRE)
ZEND_TSRMLS_CACHE_DEFINE()
#endif

PHP_INI_BEGIN()
	STD_PHP_INI_ENTRY("turbofire.output_dir", "", PHP_INI_SYSTEM, OnUpdateString, output_dir, zend_turbofire_globals, turbofire_globals)
	STD_PHP_INI_ENTRY("turbofire.token", "", PHP_INI_SYSTEM, OnUpdateString, token, zend_turbofire_globals, turbofire_globals)
	STD_PHP_INI_ENTRY("turbofire.max_nodes", "1000000", PHP_INI_SYSTEM, OnUpdateLong, max_nodes, zend_turbofire_globals, turbofire_globals)
PHP_INI_END()

static zend_always_inline uint64_t tf_now(void)
{
#ifdef __APPLE__
	return clock_gettime_nsec_np(CLOCK_UPTIME_RAW);
#elif defined(__aarch64__)
	uint64_t ticks, frequency;
	__asm__ volatile("mrs %0, cntvct_el0" : "=r"(ticks));
	__asm__("mrs %0, cntfrq_el0" : "=r"(frequency));
	return ticks / frequency * 1000000000ULL + ticks % frequency * 1000000000ULL / frequency;
#else
	struct timespec ts;
	clock_gettime(CLOCK_MONOTONIC, &ts);
	return (uint64_t) ts.tv_sec * 1000000000ULL + (uint64_t) ts.tv_nsec;
#endif
}

static zend_string *tf_copy(zend_string *value)
{
	return value ? zend_string_copy(value) : NULL;
}

static zend_always_inline uint32_t tf_function_id(zend_turbofire_globals *g, zend_function *func)
{
	bool user = ZEND_USER_CODE(func->type);
	zend_string *name = func->common.function_name;
	zend_string *class_name = func->common.scope ? func->common.scope->name : NULL;
	zend_string *file = user ? func->op_array.filename : NULL;
	uint32_t line = user ? func->op_array.line_start : 0;
	zend_ulong key = (zend_ulong) (uintptr_t) (user ? (void *) func->op_array.opcodes : (void *) func);

	zval *known = zend_hash_index_find(&g->function_index, key);
	if (known) {
		tf_function *f = &g->functions[Z_LVAL_P(known)];
		if (f->name == name && f->class_name == class_name && f->file == file && f->line == line) {
			return (uint32_t) Z_LVAL_P(known);
		}
	}
	if (g->function_count == g->function_capacity) {
		g->function_capacity = g->function_capacity ? g->function_capacity * 2 : 1024;
		g->functions = perealloc(g->functions, g->function_capacity * sizeof(tf_function), 1);
	}
	uint32_t id = g->function_count++;
	g->functions[id] = (tf_function) { tf_copy(name), tf_copy(class_name), tf_copy(file), line };
	zval value;
	ZVAL_LONG(&value, id);
	zend_hash_index_update(&g->function_index, key, &value);
	return id;
}

static zend_always_inline tf_sample tf_measure(const zend_turbofire_globals *g)
{
	tf_sample sample = { tf_now(), zend_memory_usage(0), zend_memory_peak_usage(0) };
	if (g->active) {
		sample.time = MAX(sample.time, g->tree.last.time);
		sample.peak = MAX(sample.peak, g->tree.last.peak);
	}
	return sample;
}

static tf_mode tf_requested(void);
static void tf_start(tf_mode mode);
static void tf_finish(void);

static void tf_begin(zend_execute_data *execute_data)
{
	zend_turbofire_globals *g = TF_GLOBALS();
	if (UNEXPECTED(g->awaiting_request)) {
		g->awaiting_request = false;
		tf_mode mode = tf_requested();
		if (mode == TF_TRACE) {
			zend_memory_reset_peak_usage();
		}
		if (mode != TF_OFF) {
			tf_start(mode);
		}
	}
	if (g->active) {
		tf_sample sample = tf_measure(g);
		tf_tree_enter(&g->tree, execute_data, tf_function_id(g, execute_data->func), sample);
	}
}

static void tf_end(zend_execute_data *execute_data, zval *return_value)
{
	zend_turbofire_globals *g = TF_GLOBALS();
	if (g->active) {
		tf_tree_leave(&g->tree, execute_data, tf_measure(g));
	}
}

static void tf_stack_free(zval *value)
{
	tf_stack *stack = Z_PTR_P(value);
	free(stack->frames);
	free(stack);
}

static void tf_fiber_switch(zend_fiber_context *from, zend_fiber_context *to)
{
	if (!TF(active)) {
		return;
	}
	tf_stack *stack = &TF(main_stack);
	if (to != EG(main_fiber_context)) {
		zend_ulong key = (zend_ulong) (uintptr_t) to;
		stack = zend_hash_index_find_ptr(&TF(fiber_stacks), key);
		if (!stack) {
			stack = pecalloc(1, sizeof(tf_stack), 1);
			stack->base = tf_current(TF(tree).stack);
			zend_hash_index_add_new_ptr(&TF(fiber_stacks), key, stack);
		}
	}
	tf_tree_switch(&TF(tree), stack, tf_measure(TF_GLOBALS()));
}

static void tf_fiber_destroy(zend_fiber_context *context)
{
	if (TF(active)) {
		zend_hash_index_del(&TF(fiber_stacks), (zend_ulong) (uintptr_t) context);
	}
}

static void tf_worker_begin(zend_execute_data *execute_data)
{
	TF(awaiting_request) = true;
}

static void tf_worker_end(zend_execute_data *execute_data, zval *return_value)
{
	TF(awaiting_request) = false;
	if (TF(active) || TF(sampling)) {
		tf_finish();
	}
}

static bool tf_is_request_loop(const zend_function *function)
{
	return !ZEND_USER_CODE(function->type) && function->common.function_name
		&& zend_string_equals_literal(function->common.function_name, "frankenphp_handle_request");
}

static zend_observer_fcall_handlers tf_observe(zend_execute_data *execute_data)
{
	const zend_function *function = execute_data->func;
	if (TF(resident) && tf_is_request_loop(function)) {
		return (zend_observer_fcall_handlers) { tf_worker_begin, tf_worker_end };
	}
	if (!TF(active) && !TF(resident)) {
		return (zend_observer_fcall_handlers) { NULL, NULL };
	}
	return (zend_observer_fcall_handlers) { tf_begin, tf_end };
}

static void tf_charge(zend_turbofire_globals *g, uint32_t node)
{
	g->main_stack.base = node;
	tf_tree_charge(&g->tree, (tf_sample) { tf_now(), 0, 0 });
	g->main_stack.base = TF_ROOT;
}

static bool tf_entering(const zend_execute_data *frame)
{
	const zend_op_array *code = &frame->func->op_array;
	for (const zend_op *op = code->opcodes; op < frame->opline; op++) {
		if (op->opcode != ZEND_RECV && op->opcode != ZEND_RECV_INIT) {
			return false;
		}
	}
	for (const zend_op *op = code->opcodes; op < code->opcodes + code->last; op++) {
		switch (op->opcode) {
			case ZEND_JMP:
				if (OP_JMP_ADDR(op, op->op1) == frame->opline) return false;
				break;
			case ZEND_JMPZ:
			case ZEND_JMPNZ:
			case ZEND_JMPZ_EX:
			case ZEND_JMPNZ_EX:
				if (OP_JMP_ADDR(op, op->op2) == frame->opline) return false;
				break;
		}
	}
	return true;
}

static void tf_take_sample(zend_turbofire_globals *g)
{
	uint32_t functions[TF_SAMPLE_DEPTH];
	uint32_t depth = 0;
	zend_execute_data *frame = EG(current_execute_data);
	if (frame && frame->func && ZEND_USER_CODE(frame->func->type) && tf_entering(frame)) {
		frame = frame->prev_execute_data;
	}
	for (; frame && depth < TF_SAMPLE_DEPTH; frame = frame->prev_execute_data) {
		zend_function *function = frame->func;
		if (!function || (!ZEND_USER_CODE(function->type) && !function->common.function_name)) {
			continue;
		}
		if (g->resident && tf_is_request_loop(function)) {
			break;
		}
		functions[depth++] = tf_function_id(g, function);
	}
	uint32_t node = TF_ROOT;
	while (depth) {
		uint32_t child = tf_tree_child(&g->tree, node, functions[--depth]);
		if (child == TF_NONE) {
			g->tree.dropped++;
			break;
		}
		node = child;
	}
	tf_charge(g, node);
}

static void (*tf_previous_interrupt)(zend_execute_data *execute_data);

static void tf_interrupt(zend_execute_data *execute_data)
{
	zend_turbofire_globals *g = TF_GLOBALS();
	if (g->sampling && atomic_exchange(&g->sampler.due, false)) {
		tf_take_sample(g);
	}
	if (tf_previous_interrupt) {
		tf_previous_interrupt(execute_data);
	}
}

static void *tf_sample_loop(void *argument)
{
	tf_sampler *sampler = argument;
	const struct timespec pause = { 0, TF_SAMPLE_INTERVAL };
	while (!atomic_load(&sampler->stop)) {
		nanosleep(&pause, NULL);
		atomic_store(&sampler->due, true);
		zend_atomic_bool_store_ex(sampler->interrupt, true);
	}
	return NULL;
}

static bool tf_sampler_start(tf_sampler *sampler)
{
	sigset_t all, previous;
	sampler->pid = getpid();
	sampler->interrupt = &EG(vm_interrupt);
	atomic_store(&sampler->due, false);
	atomic_store(&sampler->stop, false);
	sigfillset(&all);
	pthread_sigmask(SIG_SETMASK, &all, &previous);
	int failed = pthread_create(&sampler->thread, NULL, tf_sample_loop, sampler);
	pthread_sigmask(SIG_SETMASK, &previous, NULL);
	return !failed;
}

static bool tf_ini_on(const char *name, size_t length)
{
	zend_string *key = zend_string_init(name, length, 0);
	zend_string *value = zend_ini_get_value(key);
	zend_string_release(key);
	return value && zend_ini_parse_bool(value);
}

static bool tf_jit_loses_values(void)
{
	if (!tf_ini_on(ZEND_STRL("opcache.enable"))
		|| (strcmp(sapi_module.name, "cli") == 0 && !tf_ini_on(ZEND_STRL("opcache.enable_cli")))) {
		return false;
	}
	const char *jit = zend_ini_string(ZEND_STRL("opcache.jit"), 0);
	if (!jit || !zend_ini_long(ZEND_STRL("opcache.jit_buffer_size"), 0)) {
		return false;
	}
	if (strcmp(jit, "function") == 0) {
		return true;
	}
	char *end;
	long crto = strtol(jit, &end, 10);
	return end != jit && !*end && crto / 100 % 10 != 0 && crto / 10 % 10 != 5;
}

static tf_mode tf_parse_mode(const char *mode, size_t length)
{
	if (!length || (length == strlen("trace") && !memcmp(mode, "trace", length))) {
		return TF_TRACE;
	}
	if (length == strlen("sample") && !memcmp(mode, "sample", length)) {
		return TF_SAMPLE;
	}
	php_log_err("turbofire: unknown mode, expected trace or sample");
	return TF_OFF;
}

static tf_mode tf_requested(void)
{
	if (strcmp(sapi_module.name, "cli") == 0) {
		const char *trace = getenv("TURBOFIRE_TRACE");
		if (!trace || strcmp(trace, "1") != 0) {
			return TF_OFF;
		}
		const char *mode = getenv("TURBOFIRE_MODE");
		return tf_parse_mode(mode, mode ? strlen(mode) : 0);
	}
	size_t length = strlen(TF(token));
	if (!length) {
		return TF_OFF;
	}
	zend_is_auto_global_str(ZEND_STRL("_SERVER"));
	zval *server = &PG(http_globals)[TRACK_VARS_SERVER];
	zval *header = Z_TYPE_P(server) == IS_ARRAY ? zend_hash_str_find(Z_ARRVAL_P(server), ZEND_STRL("HTTP_X_TURBOFIRE")) : NULL;
	if (!header || Z_TYPE_P(header) != IS_STRING) {
		return TF_OFF;
	}
	zend_string *token = zend_string_init(TF(token), length, 0);
	bool allowed = php_safe_bcmp(token, Z_STR_P(header)) == 0;
	zend_string_release(token);
	if (!allowed) {
		return TF_OFF;
	}
	zval *mode = zend_hash_str_find(Z_ARRVAL_P(server), ZEND_STRL("HTTP_X_TURBOFIRE_MODE"));
	if (!mode) {
		return TF_TRACE;
	}
	return Z_TYPE_P(mode) == IS_STRING ? tf_parse_mode(Z_STRVAL_P(mode), Z_STRLEN_P(mode)) : tf_parse_mode("?", 1);
}

static zend_string *tf_request_label(void)
{
	const char *method = SG(request_info).request_method;
	if (!method) {
		return NULL;
	}
	zend_is_auto_global_str(ZEND_STRL("_SERVER"));
	zval *server = &PG(http_globals)[TRACK_VARS_SERVER];
	zval *asked = Z_TYPE_P(server) == IS_ARRAY ? zend_hash_str_find(Z_ARRVAL_P(server), ZEND_STRL("REQUEST_URI")) : NULL;
	const char *uri = asked && Z_TYPE_P(asked) == IS_STRING && Z_STRLEN_P(asked) ? Z_STRVAL_P(asked) : SG(request_info).request_uri;
	if (!uri) {
		return NULL;
	}
	size_t scheme = strcspn(uri, ":/?");
	if (strncmp(uri + scheme, "://", 3) == 0) {
		uri += scheme + 3;
		uri += strcspn(uri, "/?");
		if (*uri != '/') {
			uri = "/";
		}
	}
	smart_str label = {0};
	smart_str_appends_ex(&label, method, 1);
	smart_str_appendc_ex(&label, ' ', 1);
	smart_str_appendl_ex(&label, uri, strcspn(uri, "?"), 1);
	smart_str_0(&label);
	return label.s;
}

static bool tf_json_string(smart_str *out, const char *value, size_t length)
{
	zval text;
	ZVAL_STRINGL(&text, value, length);
	bool encoded = php_json_encode(out, &text, PHP_JSON_UNESCAPED_SLASHES | PHP_JSON_INVALID_UTF8_SUBSTITUTE) == SUCCESS;
	zval_ptr_dtor(&text);
	return encoded;
}

static bool tf_json_function(smart_str *out, const tf_function *function, bool sample)
{
	smart_str name = {0};
	if (function->class_name) {
		smart_str_appendl(&name, ZSTR_VAL(function->class_name), strlen(ZSTR_VAL(function->class_name)));
		smart_str_appends(&name, "::");
	}
	if (function->name) {
		smart_str_append(&name, function->name);
	} else if (function->file) {
		smart_str_appends(&name, "include ");
		smart_str_append(&name, function->file);
	} else {
		smart_str_appends(&name, "{main}");
	}
	smart_str_0(&name);
	smart_str_appendc(out, '[');
	bool encoded = tf_json_string(out, ZSTR_VAL(name.s), ZSTR_LEN(name.s));
	smart_str_appendc(out, ',');
	if (function->file) {
		encoded = tf_json_string(out, ZSTR_VAL(function->file), ZSTR_LEN(function->file)) && encoded;
	} else {
		smart_str_appends(out, "null");
	}
	smart_str_append_printf(out, ",%" PRIu32 "%s]", function->line, sample ? ",null" : "");
	smart_str_free(&name);
	return encoded;
}

static bool tf_json_label(smart_str *out)
{
	if (TF(label)) {
		return tf_json_string(out, ZSTR_VAL(TF(label)), ZSTR_LEN(TF(label)));
	}
	const char *script = SG(request_info).path_translated ? SG(request_info).path_translated : "php";
	return tf_json_string(out, script, strlen(script));
}

static const char *tf_refusal(const char *folder)
{
	struct stat found;
	uid_t user = geteuid();
	if (lstat(folder, &found) == -1 || (found.st_uid == user && stat(folder, &found) == -1)) {
		return "cannot be checked";
	}
	if (found.st_uid != user) {
		return "belongs to another user";
	}
	return found.st_mode & (S_IWGRP | S_IWOTH) ? "is writable by others" : NULL;
}

static void tf_write(const smart_str *out, uint64_t created)
{
	bool set = *TF(output_dir) != '\0';
	const char *folder = set ? TF(output_dir) : TF_DEFAULT_FOLDER;
	unsigned char random[8];
	char temporary[MAXPATHLEN], final[MAXPATHLEN], id[17];
	if (php_random_bytes_silent(random, sizeof random) == FAILURE) {
		return;
	}
	for (size_t i = 0; i < sizeof random; i++) {
		snprintf(id + i * 2, 3, "%02x", random[i]);
	}
	if (mkdir(folder, 0700) == -1 && errno != EEXIST) {
		php_log_err("turbofire: cannot create turbofire.output_dir");
		return;
	}
	const char *refused = set ? NULL : tf_refusal(folder);
	if (refused) {
		char warning[256];
		snprintf(warning, sizeof warning, "turbofire: no profile written, %s %s; choose a folder with turbofire.output_dir", folder, refused);
		php_log_err(warning);
		return;
	}
	snprintf(temporary, sizeof temporary, "%s/.%" PRIu64 "-%s.tmp", folder, created, id);
	snprintf(final, sizeof final, "%s/%" PRIu64 "-%s.json", folder, created, id);
	int fd = open(temporary, O_WRONLY | O_CREAT | O_EXCL | O_NOFOLLOW, 0600);
	if (fd == -1) {
		php_log_err("turbofire: cannot write to turbofire.output_dir");
		return;
	}
	const char *data = ZSTR_VAL(out->s);
	size_t left = ZSTR_LEN(out->s);
	while (left) {
		ssize_t written = write(fd, data, left);
		if (written == -1 && errno == EINTR) {
			continue;
		}
		if (written <= 0) {
			break;
		}
		data += written;
		left -= (size_t) written;
	}
	if (close(fd) == -1 || left || rename(temporary, final) == -1) {
		unlink(temporary);
		php_log_err("turbofire: cannot write the profile");
	}
}

static void tf_json_measures(smart_str *out, const tf_node *node)
{
	smart_str_append_printf(out, "%" PRIu64 ",%" PRId64 ",%" PRIu64 "]", node->time, node->memory, node->peak);
}

static void tf_report(bool sample)
{
	const tf_tree *tree = &TF(tree);
	struct timespec clock;
	clock_gettime(CLOCK_REALTIME, &clock);
	uint64_t created = (uint64_t) clock.tv_sec * 1000 + (uint64_t) clock.tv_nsec / 1000000;
	uint64_t time = tree->last.time - TF(started).time;
	smart_str out = {0};
	smart_str_append_printf(&out, "{\"format\":\"turbofire/1\",\"runtime\":\"php\",\"runtimeVersion\":\"%s\",\"mode\":\"%s\",\"createdAt\":%" PRIu64 ",\"label\":", PHP_VERSION, sample ? "sample" : "trace", created);
	bool encoded = tf_json_label(&out);
	if (sample) {
		smart_str_append_printf(&out, ",\"timeInterval\":%d,\"memoryInterval\":null,\"counts\":false,\"time\":%" PRIu64 ",\"idle\":null,\"droppedSamples\":%" PRIu64 ",\"outside\":[%" PRIu64 ",null]", TF_SAMPLE_INTERVAL, time, tree->dropped, tree->nodes[TF_ROOT].time);
	} else {
		smart_str_append_printf(&out, ",\"time\":%" PRIu64 ",\"peakMemory\":%zu,\"droppedCalls\":%" PRIu64 ",\"outside\":[", time, (size_t) tree->last.peak, tree->dropped);
		tf_json_measures(&out, &tree->nodes[TF_ROOT]);
	}
	smart_str_appends(&out, ",\"functions\":[");
	for (uint32_t i = 0; i < TF(function_count); i++) {
		if (i) {
			smart_str_appendc(&out, ',');
		}
		encoded = tf_json_function(&out, &TF(functions)[i], sample) && encoded;
	}
	smart_str_appends(&out, "],\"nodes\":[");
	for (uint32_t i = 1; i < tree->count; i++) {
		const tf_node *node = &tree->nodes[i];
		smart_str_append_printf(&out, "%s[%" PRId64 ",%" PRIu32 ",", i > 1 ? "," : "", (int64_t) node->parent - 1, node->function);
		if (sample) {
			smart_str_append_printf(&out, "%" PRIu64 ",null]", node->time);
		} else {
			smart_str_append_printf(&out, "%" PRIu64 ",", node->calls);
			tf_json_measures(&out, node);
		}
	}
	smart_str_appends(&out, "]}\n");
	smart_str_0(&out);
	if (encoded) {
		tf_write(&out, created);
	} else {
		php_log_err("turbofire: cannot write the profile");
	}
	smart_str_free(&out);
}

static PHP_GINIT_FUNCTION(turbofire)
{
#if defined(ZTS) && defined(COMPILE_DL_TURBOFIRE)
	ZEND_TSRMLS_CACHE_UPDATE();
#endif
	memset(turbofire_globals, 0, sizeof *turbofire_globals);
}

static PHP_MINIT_FUNCTION(turbofire)
{
	REGISTER_INI_ENTRIES();
	bool cli = strcmp(sapi_module.name, "cli") == 0;
	const char *mode = getenv("TURBOFIRE_MODE");
	bool sample = mode && strcmp(mode, "sample") == 0;
	bool armed = cli ? getenv("TURBOFIRE_TRACE") != NULL : *TF(token) != '\0';
	if (armed && !(cli && sample)) {
		zend_observer_fcall_register(tf_observe);
		zend_observer_fiber_switch_register(tf_fiber_switch);
		zend_observer_fiber_destroy_register(tf_fiber_destroy);
	}
	if (armed && (!cli || sample)) {
		tf_previous_interrupt = zend_interrupt_function;
		zend_interrupt_function = tf_interrupt;
	}
	return SUCCESS;
}

static PHP_MSHUTDOWN_FUNCTION(turbofire)
{
	UNREGISTER_INI_ENTRIES();
	return SUCCESS;
}

static void tf_release(void)
{
	if (TF(label)) {
		zend_string_release_ex(TF(label), 1);
		TF(label) = NULL;
	}
	for (uint32_t i = 0; i < TF(function_count); i++) {
		tf_function *f = &TF(functions)[i];
		if (f->name) zend_string_release(f->name);
		if (f->class_name) zend_string_release(f->class_name);
		if (f->file) zend_string_release(f->file);
	}
	zend_hash_destroy(&TF(function_index));
	zend_hash_destroy(&TF(fiber_stacks));
	free(TF(functions));
	free(TF(tree).nodes);
	free(TF(main_stack).frames);
	TF(functions) = NULL;
	TF(function_count) = TF(function_capacity) = 0;
	memset(&TF(main_stack), 0, sizeof(tf_stack));
}

static void tf_start(tf_mode mode)
{
	if (mode == TF_SAMPLE && tf_jit_loses_values()) {
		php_log_err("turbofire: cannot sample with opcache's function JIT, use opcache.jit=tracing");
		return;
	}
	zend_hash_init(&TF(function_index), 1024, NULL, NULL, 1);
	zend_hash_init(&TF(fiber_stacks), 8, NULL, tf_stack_free, 1);
	TF(label) = tf_request_label();
	TF(started) = mode == TF_SAMPLE ? (tf_sample) { tf_now(), 0, 0 } : tf_measure(TF_GLOBALS());
	tf_tree_start(&TF(tree), &TF(main_stack), 4096, (uint32_t) MAX(1, MIN(TF(max_nodes), UINT32_MAX - 1)), TF(started));
	if (mode == TF_TRACE) {
		TF(active) = true;
		return;
	}
	TF(sampling) = tf_sampler_start(&TF(sampler));
	if (!TF(sampling)) {
		php_log_err("turbofire: cannot start the sampler");
		tf_release();
	}
}

static void tf_finish(void)
{
	zend_set_memory_limit(SIZE_MAX);
	if (!TF(sampling)) {
		tf_tree_charge(&TF(tree), tf_measure(TF_GLOBALS()));
		TF(active) = false;
		tf_report(false);
	} else {
		TF(sampling) = false;
		if (getpid() == TF(sampler).pid) {
			atomic_store(&TF(sampler).stop, true);
			pthread_join(TF(sampler).thread, NULL);
			tf_charge(TF_GLOBALS(), TF_ROOT);
			tf_report(true);
		}
	}
	tf_release();
	zend_set_memory_limit(PG(memory_limit));
}

static PHP_RINIT_FUNCTION(turbofire)
{
#if defined(ZTS) && defined(COMPILE_DL_TURBOFIRE)
	ZEND_TSRMLS_CACHE_UPDATE();
#endif
	TF(awaiting_request) = false;
	TF(resident) = *TF(token) && strcmp(sapi_module.name, "frankenphp") == 0;
	tf_mode mode = tf_requested();
	if (mode != TF_OFF) {
		tf_start(mode);
	}
	return SUCCESS;
}

static PHP_RSHUTDOWN_FUNCTION(turbofire)
{
	if (TF(active) || TF(sampling)) {
		tf_finish();
	}
	return SUCCESS;
}

static PHP_MINFO_FUNCTION(turbofire)
{
	php_info_print_table_start();
	php_info_print_table_row(2, "Turbofire", TURBOFIRE_VERSION);
	php_info_print_table_end();
	DISPLAY_INI_ENTRIES();
}

static const zend_module_dep turbofire_deps[] = {
	ZEND_MOD_REQUIRED("json")
	ZEND_MOD_REQUIRED("random")
	ZEND_MOD_END
};

zend_module_entry turbofire_module_entry = {
	STANDARD_MODULE_HEADER_EX,
	NULL,
	turbofire_deps,
	"turbofire",
	NULL,
	PHP_MINIT(turbofire),
	PHP_MSHUTDOWN(turbofire),
	PHP_RINIT(turbofire),
	PHP_RSHUTDOWN(turbofire),
	PHP_MINFO(turbofire),
	TURBOFIRE_VERSION,
	PHP_MODULE_GLOBALS(turbofire),
	PHP_GINIT(turbofire),
	NULL,
	NULL,
	STANDARD_MODULE_PROPERTIES_EX
};

#ifdef COMPILE_DL_TURBOFIRE
ZEND_GET_MODULE(turbofire)
#endif
