#include <assert.h>
#include <stddef.h>
#ifndef EVENTS
#define EVENTS 5
#endif
#if !defined(GROWTH)
static void *pool(void *pointer);
#define TF_REALLOC(pointer, size) pool(pointer)
#endif
#define TF_STACK_CAPACITY 1
#include "../extension/engine.h"

#define STACKS 2
#define FUNCTIONS 2

#if !defined(GROWTH)
static tf_node node_pool[EVENTS + 2];
static tf_frame frame_pool[STACKS][EVENTS + 1];
static uint32_t pools;
static void *pool(void *pointer)
{
	if (pointer) {
		return pointer;
	}
	uint32_t taken = pools++;
	return taken ? (void *) frame_pool[taken - 1] : (void *) node_pool;
}
#endif

uint64_t nondet_u64(void);
uint32_t nondet_u32(void);

static tf_sample next_sample(tf_sample previous)
{
#ifdef STRUCTURE
	return previous;
#endif
	tf_sample sample = { nondet_u64(), nondet_u64(), nondet_u64() };
	__CPROVER_assume(sample.time >= previous.time && sample.peak >= previous.peak);
	__CPROVER_assume(sample.memory <= INT64_MAX);
	return sample;
}

int main(void)
{
	tf_stack stacks[STACKS] = {0};
	char owners[STACKS][EVENTS];
	uint32_t path[STACKS][EVENTS + 1] = {0};
	uint32_t depth[STACKS] = {0};
	bool started[STACKS] = { true, false };
	uint32_t active = 0, enters = 0, dropped = 0;
	uint32_t limit = nondet_u32();
	__CPROVER_assume(limit >= 1 && limit <= EVENTS + 1);
	tf_sample first = next_sample((tf_sample) {0});
	tf_sample sample = first;
	tf_tree tree;
	tf_tree_start(&tree, &stacks[0], 1, limit, first);

	for (uint32_t i = 0; i < EVENTS; i++) {
		sample = next_sample(sample);
		uint32_t event = nondet_u32();
		uint32_t before = path[active][depth[active]];
		if (event == 0) {
			uint32_t function = nondet_u32();
			__CPROVER_assume(function < FUNCTIONS);
			uint64_t lost = tree.dropped;
			tf_tree_enter(&tree, &owners[active][depth[active]], function, sample);
			enters++;
			uint32_t now = tf_current(tree.stack);
			depth[active]++;
			if (tree.dropped > lost) {
				dropped++;
				assert(now == before && tree.count == limit);
			} else {
				assert(tree.nodes[now].function == function);
				assert(tree.nodes[now].parent == before);
			}
			path[active][depth[active]] = now;
		} else if (event == 1 && depth[active]) {
			depth[active]--;
			tf_tree_leave(&tree, &owners[active][depth[active]], sample);
			assert(tf_current(tree.stack) == path[active][depth[active]]);
		} else {
			uint32_t target = 1 - active;
			if (!started[target]) {
				started[target] = true;
				stacks[target].base = before;
				path[target][0] = before;
			}
			tf_tree_switch(&tree, &stacks[target], sample);
			active = target;
			assert(tf_current(tree.stack) == path[active][depth[active]]);
		}
	}

#ifndef GROWTH
	uint64_t time = 0, memory = 0, peak = 0, calls = 0;
	for (uint32_t i = 0; i < tree.count; i++) {
		time += tree.nodes[i].time;
		memory += (uint64_t) tree.nodes[i].memory;
		peak += tree.nodes[i].peak;
		if (i) {
			calls += tree.nodes[i].calls;
			assert(tree.nodes[i].parent < i);
		}
		for (uint32_t j = 1; j < i; j++) {
			assert(tree.nodes[i].parent != tree.nodes[j].parent || tree.nodes[i].function != tree.nodes[j].function);
		}
	}
	assert(time == sample.time - first.time);
	assert(memory == sample.memory - first.memory);
	assert(peak == sample.peak - first.peak);
	assert(calls + tree.dropped == enters && tree.dropped == dropped);
	assert(tree.count <= limit);
#endif
	return 0;
}
