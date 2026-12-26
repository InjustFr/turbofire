#ifndef TURBOFIRE_ENGINE_H
#define TURBOFIRE_ENGINE_H

#include <stdbool.h>
#include <stdint.h>
#include <stdlib.h>

#ifndef TF_REALLOC
#define TF_REALLOC(pointer, size) realloc(pointer, size)
#endif

#ifndef TF_STACK_CAPACITY
#define TF_STACK_CAPACITY 64
#endif

#define TF_NONE UINT32_MAX
#define TF_ROOT 0

typedef struct {
	uint64_t time;
	uint64_t memory;
	uint64_t peak;
} tf_sample;

typedef struct {
	uint32_t parent;
	uint32_t function;
	uint32_t first_child;
	uint32_t next_sibling;
	uint64_t calls;
	uint64_t time;
	int64_t memory;
	uint64_t peak;
} tf_node;

typedef struct {
	const void *owner;
	uint32_t node;
} tf_frame;

typedef struct {
	tf_frame *frames;
	uint32_t depth;
	uint32_t capacity;
	uint32_t base;
} tf_stack;

typedef struct {
	tf_node *nodes;
	uint32_t count;
	uint32_t capacity;
	uint32_t limit;
	uint64_t dropped;
	tf_stack *stack;
	tf_sample last;
} tf_tree;

static inline uint32_t tf_current(const tf_stack *stack)
{
	return stack->depth ? stack->frames[stack->depth - 1].node : stack->base;
}

static inline void tf_tree_start(tf_tree *tree, tf_stack *stack, uint32_t capacity, uint32_t limit, tf_sample sample)
{
	*tree = (tf_tree) { TF_REALLOC(NULL, capacity * sizeof(tf_node)), 1, capacity, limit, 0, stack, sample };
	tree->nodes[TF_ROOT] = (tf_node) { TF_NONE, TF_NONE, TF_NONE, TF_NONE, 1, 0, 0, 0 };
}

static inline void tf_tree_charge(tf_tree *tree, tf_sample sample)
{
	tf_node *node = &tree->nodes[tf_current(tree->stack)];
	node->time += sample.time - tree->last.time;
	node->memory += (int64_t) (sample.memory - tree->last.memory);
	node->peak += sample.peak - tree->last.peak;
	tree->last = sample;
}

static inline uint32_t tf_tree_child(tf_tree *tree, uint32_t parent, uint32_t function)
{
	tf_node *nodes = tree->nodes;
	uint32_t previous = TF_NONE;
	for (uint32_t i = nodes[parent].first_child; i != TF_NONE; previous = i, i = nodes[i].next_sibling) {
		if (nodes[i].function != function) {
			continue;
		}
		if (previous != TF_NONE) {
			nodes[previous].next_sibling = nodes[i].next_sibling;
			nodes[i].next_sibling = nodes[parent].first_child;
			nodes[parent].first_child = i;
		}
		return i;
	}
	if (tree->count >= tree->limit) {
		return TF_NONE;
	}
	if (tree->count == tree->capacity) {
		tree->capacity *= 2;
		tree->nodes = nodes = TF_REALLOC(nodes, tree->capacity * sizeof(tf_node));
	}
	uint32_t id = tree->count++;
	nodes[id] = (tf_node) { parent, function, TF_NONE, nodes[parent].first_child, 0, 0, 0, 0 };
	nodes[parent].first_child = id;
	return id;
}

static inline void tf_tree_enter(tf_tree *tree, const void *owner, uint32_t function, tf_sample sample)
{
	tf_tree_charge(tree, sample);
	tf_stack *stack = tree->stack;
	uint32_t node = tf_tree_child(tree, tf_current(stack), function);
	if (node == TF_NONE) {
		tree->dropped++;
		return;
	}
	if (stack->depth == stack->capacity) {
		stack->capacity = stack->capacity ? stack->capacity * 2 : TF_STACK_CAPACITY;
		stack->frames = TF_REALLOC(stack->frames, stack->capacity * sizeof(tf_frame));
	}
	stack->frames[stack->depth++] = (tf_frame) { owner, node };
	tree->nodes[node].calls++;
}

static inline void tf_tree_leave(tf_tree *tree, const void *owner, tf_sample sample)
{
	tf_tree_charge(tree, sample);
	tf_stack *stack = tree->stack;
	if (stack->depth && stack->frames[stack->depth - 1].owner == owner) {
		stack->depth--;
	}
}

static inline void tf_tree_switch(tf_tree *tree, tf_stack *stack, tf_sample sample)
{
	tf_tree_charge(tree, sample);
	tree->stack = stack;
}

#endif
