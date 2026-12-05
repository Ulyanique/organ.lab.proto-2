---
"organum-infinitum": minor
---

Add a document migration framework and ship document version 2 (`view` moved out of the saved
patch). Older saved patches migrate on load; unknown future versions are refused rather than
guessed.

BREAKING (storage only): the saved document is `{version: 2, graph}`. Patches written by this
build no longer open in older builds; the wire envelope stays `labs.patch/1` v1.
