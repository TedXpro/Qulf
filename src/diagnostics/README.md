# diagnostics

Messages that explain mistakes. Every phase reports through this folder, so all messages look the same: the line, the exact place marked, what is wrong in plain words, and what to do.

| File | Contains |
| --- | --- |
| [`messages.ts`](messages.ts) | every message, in English and Amharic |
| [`diagnostic.ts`](diagnostic.ts) | creating a mistake, and showing it |
| [`source.ts`](source.ts) | finding the line of a position in the program |
