# Stopping the program with an explanation.
#
# The compiler makes a table of all places where something can go wrong. Each row
# is [address, message, line number, text of the line, column, width]. So checks
# cost nothing while everything goes well: the program only carries a table that
# nobody looks at.

# The place in the program that asked for the work being done now. Only needed by
# routines that call themselves or that run a `text` method.
.globl site
.data
.align 2
site: .word 0

# with_site: runs the routine $t9, and remembers who asked for it.
.globl with_site
.text
with_site:
    addiu $sp, $sp, -8
    sw $ra, 4($sp)
    lw $t8, site
    sw $t8, 0($sp)
    sw $ra, site
    jalr $t9
    lw $t8, 0($sp)
    sw $t8, site
    lw $ra, 4($sp)
    addiu $sp, $sp, 8
    jr $ra

# Every routine that can fail does so while $ra still says who called it.
.globl fail_too_large
.text
fail_too_large:
    la $v1, message_resultTooLarge
    j fail

.globl fail_zero
.text
fail_zero:
    la $v1, message_divisionByZero
    j fail

.globl fail_no_item
.text
fail_no_item:
    la $v1, message_noSuchItem
    j fail

.globl fail_no_key
.text
fail_no_key:
    la $v1, message_noSuchKey
    j fail

.globl fail_no_input
.text
fail_no_input:
    la $v1, message_noMoreInput
    j fail

.globl fail_deep
.text
fail_deep:
    lw $ra, site
    la $v1, message_tooDeep
    j fail

# fail: shows the place and a message, and stops.
#   $ra: an address from the table, $v1: the message
.globl fail
.text
fail:
    la $t0, places
fail_find:
    lw $t1, 0($t0)
    beq $t1, $zero, fail_message    # not in the table: only show the message
    beq $t1, $ra, fail_place
    addiu $t0, $t0, 24
    j fail_find
fail_place:
    move $s0, $t0
    la $a0, place_start             # "even_sum.qulf, line "
    jal write_failure
    lw $a1, 8($s0)
    jal whole_digits
    jal write_failure_bytes
    la $a0, place_line              # an empty line, and the margin
    jal write_failure
    lw $a0, 12($s0)
    jal write_failure
    la $a0, place_marks
    jal write_failure
    lw $s1, 16($s0)
fail_column:
    beq $s1, $zero, fail_width_start
    la $a1, fail_letters
    li $a2, 1
    jal write_failure_bytes
    addiu $s1, $s1, -1
    j fail_column
fail_width_start:
    lw $s1, 20($s0)
fail_width:
    beq $s1, $zero, fail_place_end
    la $a1, fail_letters+1
    li $a2, 1
    jal write_failure_bytes
    addiu $s1, $s1, -1
    j fail_width
fail_place_end:
    la $a1, fail_letters+2
    li $a2, 2
    jal write_failure_bytes
fail_message:
    move $a0, $v1
    jal write_failure
    la $a1, fail_letters+2
    li $a2, 1
    jal write_failure_bytes
    li $a0, 1
    li $v0, 17
    syscall

.globl fail_letters
.data
fail_letters: .ascii " ^\n\n"

# write_failure: writes the text $a0 to where mistakes go.
.globl write_failure
.text
write_failure:
    lw $a2, 8($a0)
    addiu $a1, $a0, 12
    j write_failure_bytes

.globl write_failure_bytes
.text
write_failure_bytes:
    li $v0, 15
    li $a0, 2
    syscall
    jr $ra

# stopped: continues here when an instruction could not be done.
#   $k0: its address, $k1: why, times 4
.globl stopped
.text
stopped:
    la $t0, places
stopped_find:
    lw $t1, 0($t0)
    beq $t1, $zero, stopped_in_runtime
    bne $t1, $k0, stopped_next
    # A row without a message is about the call right before this instruction.
    lw $v1, 4($t0)
    bne $v1, $zero, fail_place
stopped_next:
    addiu $t0, $t0, 24
    j stopped_find
stopped_in_runtime:
    # Then $ra still says which line called the routine.
    li $t0, 48                      # 12: the result does not fit
    beq $k1, $t0, fail_too_large
    la $v1, message_outOfMemory
    move $ra, $zero
    j fail
