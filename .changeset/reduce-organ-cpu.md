---
"organum-infinitum": patch
---

Use a preallocated eight-voice pool per organ and create coupler ranks only when enabled, reducing audio load without constructing voices while notes are scheduled. Dense patches may steal voices sooner than the previous 24-voice pool.
