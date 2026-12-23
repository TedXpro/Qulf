# runtime

MIPS32 assembly that is added to every compiled program: objects, text, lists, dictionaries, and the scheduler behind `together`.

People who write Qulf never see it. It provides everything the language has and the processor does not.

**Theory:** memory layout, dynamic dispatch, hash tables, context switching.
**Built in:** text and lists in step 5, objects and dictionaries in step 6, `together` in step 7.
