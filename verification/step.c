#include <assert.h>
#include <stdint.h>

static void *grow(void *pointer);
#define TF_REALLOC(pointer, size) grow(pointer)
#include "../extension/engine.h"

#ifndef NODES
#define NODES 4
#endif
#ifndef MEMORY_MAX
#define MEMORY_MAX (1ULL << 47)
#endif

static tf_node nodes[NODES + 1];
static void *grow(void *pointer)
{
	return pointer;
}

tf_tree nondet_tree(void);
tf_node nondet_node(void);
tf_sample nondet_sample(void);
uint32_t nondet_u32(void);

int main(void)
{
	tf_tree tree = nondet_tree();
	tf_frame frames[2] = { { &frames[0], nondet_u32() }, { &frames[1], nondet_u32() } };
	tf_stack stack = { frames, nondet_u32(), 2, nondet_u32() };
	tf_stack other = { 0, 0, 0, nondet_u32() };
	tree.nodes = nodes;
	tree.capacity = NODES + 1;
	tree.stack = &stack;
	__CPROVER_assume(tree.count >= 1 && tree.count <= NODES && stack.depth <= 1);
	__CPROVER_assume(stack.base < tree.count && frames[0].node < tree.count && other.base < tree.count);
	for (uint32_t i = 0; i < NODES; i++) {
		nodes[i] = nondet_node();
		__CPROVER_assume(nodes[i].first_child == TF_NONE || nodes[i].first_child < tree.count);
		__CPROVER_assume(nodes[i].next_sibling == TF_NONE || (nodes[i].next_sibling > i && nodes[i].next_sibling < tree.count));
		__CPROVER_assume(nodes[i].memory <= (int64_t) MEMORY_MAX && nodes[i].memory >= -(int64_t) MEMORY_MAX);
	}
	tf_sample sample = nondet_sample();
	__CPROVER_assume(sample.time >= tree.last.time && sample.peak >= tree.last.peak);
	__CPROVER_assume(sample.memory <= MEMORY_MAX && tree.last.memory <= MEMORY_MAX);

	tf_node before[NODES];
	for (uint32_t i = 0; i < NODES; i++) {
		before[i] = nodes[i];
	}
	uint32_t count = tree.count;
	tf_sample last = tree.last;
	uint32_t charged = tf_current(&stack);
#ifndef EVENT
#define EVENT nondet_u32()
#endif
	uint32_t event = EVENT;
	if (event == 0) {
		tf_tree_enter(&tree, &frames[1], nondet_u32(), sample);
	} else if (event == 1) {
		tf_tree_leave(&tree, stack.depth ? &frames[0] : (void *) 0, sample);
	} else {
		tf_tree_switch(&tree, &other, sample);
	}
	for (uint32_t i = 0; i < count; i++) {
		bool paid = i == charged;
		assert(nodes[i].time == before[i].time + (paid ? sample.time - last.time : 0));
		assert((uint64_t) nodes[i].memory == (uint64_t) before[i].memory + (paid ? sample.memory - last.memory : 0));
		assert(nodes[i].peak == before[i].peak + (paid ? sample.peak - last.peak : 0));
	}
	assert(tree.count == count || (tree.count == count + 1 && event == 0));
	if (tree.count > count) {
		assert(nodes[count].time == 0 && nodes[count].memory == 0 && nodes[count].peak == 0);
	}
	assert(tree.last.time == sample.time && tree.last.memory == sample.memory && tree.last.peak == sample.peak);
	return 0;
}
