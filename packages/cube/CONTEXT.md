# Garage 2x2 Cube Domain

## Purpose

`@garage/cube` owns the 2x2 Rubik's Cube puzzle model, WCA move notation,
scramble generation, Beginner Layer-by-Layer (LBL) step coach, muscle-memory
drills, and progress/RPC contracts shared by the Cube Worker and web app.

## Orientation convention

The solved state holds **Yellow on Up (`U`)**, **White on Down (`D`)**, and
**Green on Front (`F`)** (with Orange on `R`, Blue on `B`, Red on `L`).
This matches the standard Western color scheme and keeps White on the bottom
throughout the 3-step Beginner Method.

## Invariants

- Every move is a pure permutation of the 24 sticker indices (`0..23`).
- Every quarter turn satisfies `M^4 = I` and `M M' = I`.
- The Beginner Coach must solve any reachable 2x2 scramble using only beginner
  steps (White layer insertions, Sune for Yellow OLL, and T-Perm for final
  corner permutation).

## Teaching sequences

For sizes 2 through 5, traceSequence rewinds the completed prefix and uses
stickerDestinations to follow a single sticker through the whole sequence.
A sticker's identity comes from its position at the start, even when several
stickers have the same color. Practice cases start from the inverse of their
solution applied to a solved cube. Repetitions of setup variants count toward
the same drill within that puzzle size.
