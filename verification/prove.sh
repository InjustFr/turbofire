#!/bin/bash
set -u
cd "$(dirname "$0")"
self=$PWD/$(basename "$0")
work=$(mktemp -d); trap 'rm -rf "$work"' EXIT
checks="--unwinding-assertions --bounds-check --pointer-check --signed-overflow-check --no-malloc-may-fail"
prove() { local name=$1 engine=$2 file=$3; shift 3; sed "s#\.\./extension/engine.h#$engine#" "$file" > "$work/$name.c"; cbmc "$work/$name.c" "$@" $checks; }
real=$PWD/../extension/engine.h
proof() { local name=$1 start=$SECONDS; shift; prove "$name" "$real" "$@" > "$work/$name.log" 2>&1; local code=$?
  if [ $code = 0 ]; then touch "$work/$name.passed"; echo "PROVED  $name ($(grep -oE '0 of [0-9]+ failed' "$work/$name.log"), $((SECONDS-start))s)"; else echo "FAILED  $name (exit $code)"; grep -E ': FAILURE|rror' "$work/$name.log"; touch "$work/failed"; fi; }
mutant() { local name=$1 from=$2 to=$3; shift 3; FROM=$from TO=$to perl -0pe 's/\Q$ENV{FROM}\E/$ENV{TO}/' "$real" > "$work/$name.h"
  cmp -s "$real" "$work/$name.h" && { echo "STALE   $name: the code it breaks has changed"; touch "$work/failed"; return; }
  prove "$name" "$work/$name.h" "$@" --stop-on-fail > "$work/$name.log" 2>&1; local code=$?
  if [ $code = 10 ]; then touch "$work/$name.passed"; echo "CAUGHT  $name: $(grep -A3 'Violated property' "$work/$name.log" | sed -n '3p' | xargs)"; else echo "MISSED  $name (exit $code)"; touch "$work/failed"; fi; }
limit() { while [ "$(jobs -rp | wc -l)" -ge "${JOBS:-6}" ]; do sleep 0.1; done; }
step="step.c --unwind 6"; tree="engine.c -DSTRUCTURE -DEVENTS=3 --unwind 6"
proof enter-charges-one-node $step -DEVENT=0 -DNODES=3 & limit
proof leave-charges-one-node $step -DEVENT=1 & limit
proof switch-charges-one-node $step -DEVENT=2 & limit
proof tree-matches-calls engine.c -DSTRUCTURE -DEVENTS=4 --unwind 7 & limit
mutant leave-forgets-time 'tf_tree_charge(tree, sample);
	tf_stack *stack = tree->stack;
	if' 'tf_stack *stack = tree->stack;
	if' $step -DEVENT=1 & limit
mutant switch-forgets-time 'tf_tree_charge(tree, sample);
	tree->stack' 'tree->stack' $step -DEVENT=2 & limit
mutant clock-not-advanced '	tree->last = sample;
' '' $step -DEVENT=2 & limit
mutant call-not-counted 'tree->nodes[node].calls++;' '' $tree & limit
mutant dropped-call-closes-caller ' && stack->frames[stack->depth - 1].owner == owner' '' $tree & limit
mutant limit-off-by-one 'tree->count >= tree->limit' 'tree->count > tree->limit' $tree & limit
mutant children-merged 'nodes[i].function != function' 'false' $tree & limit
wait
expected=$(grep -cE '^(proof|mutant) [a-z]' "$self")
passed=$(find "$work" -name '*.passed' | wc -l | xargs)
echo "$passed of $expected checks passed"
[ "$passed" = "$expected" ] && [ ! -e "$work/failed" ]
