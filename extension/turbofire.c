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
#include <sys/stat.h>
#include <time.h>
#include <unistd.h>

#define TURBOFIRE_VERSION "0.1.0"
#define TF_REALLOC(pointer, size) perealloc(pointer, size, 1)
#include "engine.h"

typedef struct {
	zend_string *name;
	zend_string *class_name;
	zend_string *file;
	uint32_t line;
} tf_function;

ZEND_BEGIN_MODULE_GLOBALS(turbofire)
	bool active;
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
	zend_string *label;
ZEND_END_MODULE_GLOBALS(turbofire)

ZEND_DECLARE_MODULE_GLOBALS(turbofire)
#define TF(v) ZEND_MODULE_GLOBALS_ACCESSOR(turbofire, v)
#define TF_GLOBALS() ZEND_MODULE_GLOBALS_BULK(turbofire)
#if defined(ZTS) && defined(COMPILE_DL_TURBOFIRE)
ZEND_TSRMLS_CACHE_DEFINE()
#endif

PHP_INI_BEGIN()
	STD_PHP_INI_ENTRY("turbofire.output_dir", "/tmp/turbofire", PHP_INI_SYSTEM, OnUpdateString, output_dir, zend_turbofire_globals, turbofire_globals)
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

static uint32_t tf_function_id(zend_turbofire_globals *g, zend_function *func)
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

static bool tf_requested(void);
static void tf_start(void);
static void tf_finish(void);

static void tf_begin(zend_execute_data *execute_data)
{
	zend_turbofire_globals *g = TF_GLOBALS();
	if (UNEXPECTED(g->awaiting_request)) {
		g->awaiting_request = false;
		if (tf_requested()) {
			zend_memory_reset_peak_usage();
			tf_start();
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
	if (TF(active)) {
		tf_finish();
	}
}

static zend_observer_fcall_handlers tf_observe(zend_execute_data *execute_data)
{
	const zend_function *function = execute_data->func;
	if (TF(resident) && !ZEND_USER_CODE(function->type) && function->common.function_name
		&& zend_string_equals_literal(function->common.function_name, "frankenphp_handle_request")) {
		return (zend_observer_fcall_handlers) { tf_worker_begin, tf_worker_end };
	}
	if (!TF(active) && !TF(resident)) {
		return (zend_observer_fcall_handlers) { NULL, NULL };
	}
	return (zend_observer_fcall_handlers) { tf_begin, tf_end };
}

static bool tf_requested(void)
{
	if (strcmp(sapi_module.name, "cli") == 0) {
		const char *trace = getenv("TURBOFIRE_TRACE");
		return trace && strcmp(trace, "1") == 0;
	}
	size_t length = strlen(TF(token));
	if (!length) {
		return false;
	}
	zend_is_auto_global_str(ZEND_STRL("_SERVER"));
	zval *server = &PG(http_globals)[TRACK_VARS_SERVER];
	zval *header = Z_TYPE_P(server) == IS_ARRAY ? zend_hash_str_find(Z_ARRVAL_P(server), ZEND_STRL("HTTP_X_TURBOFIRE")) : NULL;
	if (!header || Z_TYPE_P(header) != IS_STRING) {
		return false;
	}
	zend_string *token = zend_string_init(TF(token), length, 0);
	bool allowed = php_safe_bcmp(token, Z_STR_P(header)) == 0;
	zend_string_release(token);
	return allowed;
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

static void tf_json_string(smart_str *out, const char *value, size_t length)
{
	zval text;
	ZVAL_STRINGL(&text, value, length);
	php_json_encode(out, &text, PHP_JSON_UNESCAPED_SLASHES | PHP_JSON_INVALID_UTF8_SUBSTITUTE);
	zval_ptr_dtor(&text);
}

static void tf_json_function(smart_str *out, const tf_function *function)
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
	tf_json_string(out, ZSTR_VAL(name.s), ZSTR_LEN(name.s));
	smart_str_appendc(out, ',');
	if (function->file) {
		tf_json_string(out, ZSTR_VAL(function->file), ZSTR_LEN(function->file));
	} else {
		smart_str_appends(out, "null");
	}
	smart_str_append_printf(out, ",%" PRIu32 "]", function->line);
	smart_str_free(&name);
}

static void tf_json_label(smart_str *out)
{
	if (TF(label)) {
		tf_json_string(out, ZSTR_VAL(TF(label)), ZSTR_LEN(TF(label)));
		return;
	}
	const char *script = SG(request_info).path_translated ? SG(request_info).path_translated : "php";
	tf_json_string(out, script, strlen(script));
}

static void tf_write(const smart_str *out, uint64_t created)
{
	unsigned char random[8];
	char temporary[MAXPATHLEN], final[MAXPATHLEN], id[17];
	if (php_random_bytes_silent(random, sizeof random) == FAILURE) {
		return;
	}
	for (size_t i = 0; i < sizeof random; i++) {
		snprintf(id + i * 2, 3, "%02x", random[i]);
	}
	if (mkdir(TF(output_dir), 0700) == -1 && errno != EEXIST) {
		php_log_err("turbofire: cannot create turbofire.output_dir");
		return;
	}
	snprintf(temporary, sizeof temporary, "%s/.%" PRIu64 "-%s.tmp", TF(output_dir), created, id);
	snprintf(final, sizeof final, "%s/%" PRIu64 "-%s.json", TF(output_dir), created, id);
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

static void tf_report(void)
{
	const tf_tree *tree = &TF(tree);
	struct timespec clock;
	clock_gettime(CLOCK_REALTIME, &clock);
	uint64_t created = (uint64_t) clock.tv_sec * 1000 + (uint64_t) clock.tv_nsec / 1000000;
	smart_str out = {0};
	smart_str_append_printf(&out, "{\"format\":\"turbofire/1\",\"runtime\":\"php\",\"runtimeVersion\":\"%s\",\"mode\":\"trace\",\"createdAt\":%" PRIu64 ",\"label\":", PHP_VERSION, created);
	tf_json_label(&out);
	smart_str_append_printf(&out, ",\"time\":%" PRIu64 ",\"peakMemory\":%zu,\"droppedCalls\":%" PRIu64 ",\"outside\":[", tree->last.time - TF(started).time, (size_t) tree->last.peak, tree->dropped);
	tf_json_measures(&out, &tree->nodes[TF_ROOT]);
	smart_str_appends(&out, ",\"functions\":[");
	for (uint32_t i = 0; i < TF(function_count); i++) {
		if (i) {
			smart_str_appendc(&out, ',');
		}
		tf_json_function(&out, &TF(functions)[i]);
	}
	smart_str_appends(&out, "],\"nodes\":[");
	for (uint32_t i = 1; i < tree->count; i++) {
		const tf_node *node = &tree->nodes[i];
		smart_str_append_printf(&out, "%s[%" PRId64 ",%" PRIu32 ",%" PRIu64 ",", i > 1 ? "," : "", (int64_t) node->parent - 1, node->function, node->calls);
		tf_json_measures(&out, node);
	}
	smart_str_appends(&out, "]}\n");
	smart_str_0(&out);
	tf_write(&out, created);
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
	if (strcmp(sapi_module.name, "cli") == 0 ? getenv("TURBOFIRE_TRACE") != NULL : *TF(token) != '\0') {
		zend_observer_fcall_register(tf_observe);
		zend_observer_fiber_switch_register(tf_fiber_switch);
		zend_observer_fiber_destroy_register(tf_fiber_destroy);
	}
	return SUCCESS;
}

static PHP_MSHUTDOWN_FUNCTION(turbofire)
{
	UNREGISTER_INI_ENTRIES();
	return SUCCESS;
}

static void tf_start(void)
{
	zend_hash_init(&TF(function_index), 1024, NULL, NULL, 1);
	zend_hash_init(&TF(fiber_stacks), 8, NULL, tf_stack_free, 1);
	TF(label) = tf_request_label();
	TF(started) = tf_measure(TF_GLOBALS());
	tf_tree_start(&TF(tree), &TF(main_stack), 4096, (uint32_t) MAX(1, MIN(TF(max_nodes), UINT32_MAX - 1)), TF(started));
	TF(active) = true;
}

static void tf_finish(void)
{
	tf_tree_charge(&TF(tree), tf_measure(TF_GLOBALS()));
	TF(active) = false;
	tf_report();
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

static PHP_RINIT_FUNCTION(turbofire)
{
#if defined(ZTS) && defined(COMPILE_DL_TURBOFIRE)
	ZEND_TSRMLS_CACHE_UPDATE();
#endif
	TF(awaiting_request) = false;
	TF(resident) = *TF(token) && strcmp(sapi_module.name, "frankenphp") == 0;
	if (tf_requested()) {
		tf_start();
	}
	return SUCCESS;
}

static PHP_RSHUTDOWN_FUNCTION(turbofire)
{
	if (TF(active)) {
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
