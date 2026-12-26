# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Stack

Vue 3 and TypeScript, served by a local Node process. The PHP side is a C extension.

## Users

Developers new to profiling: they have a slow page or script and no profiling habit. They need to be told in plain words what is slow and where, before any graph. Developers who already use Blackfire or qcachegrind, and AI assistants, come next.

## Product Purpose

Two jobs. First, find the cause of one slow request: from an opened profile, reach the guilty function and the code that calls it, quickly. Second, compare two profiles: see what a change made slower, faster, heavier or called more often. Handing a report to an assistant supports both.

## Positioning

Exact call counts, time and memory per caller from a call-tree engine checked by a model checker, on the developer's own machine, in a form both people and AI assistants can read.

## Operating Context

Used next to an editor and a terminal, on localhost. A profile is one JSON file written by the traced process.

## Capabilities and Constraints

- PHP first, 8.3 to 8.6, FrankenPHP workers included; Node later.
- PHP tracing is exact in counts. Its time includes a small cost per call, which shows on functions called a very large number of times.
- Node figures will be sampled and must be labelled as such.
- A profile can hold up to a million nodes.
- No account, no hosted service, nothing sent anywhere.
- English and French.

## Evidence on Hand

`make accuracy`, `make prove` and `make bench`. No users, testimonials or comparisons with other profilers yet: never invent any.

## Product Principles

1. Say what is slow before showing how it was measured.
2. A hint is worded as a hint; an exact figure is exact.
3. Every figure leads to its caller and its line of code.
4. The profiler stays cheaper than the problem it looks for.
