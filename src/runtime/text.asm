# Text is [3, how many letters, how many bytes, the bytes ...]. Letters are kept
# as UTF-8, where an English letter takes one byte and an Amharic one three. A
# text never changes once it is finished.

# join_text: a + b.   $a0, $a1: the texts      gives $v0
.globl join_text
.text
join_text:
    addiu $sp, $sp, -16
    sw $ra, 0($sp)
    sw $a0, 4($sp)
    sw $a1, 8($sp)
    jal start_text
    move $a0, $v0
    lw $a1, 4($sp)
    jal append_text
    move $a0, $v0
    lw $a1, 8($sp)
    lw $ra, 0($sp)
    addiu $sp, $sp, 16
    j append_text

# text_compare: which text comes first in the alphabet.
#   $a0, $a1: the texts      gives $v0: below 0, 0 or above 0
# Comparing UTF-8 byte by byte gives the same order as comparing the letters.
.globl text_compare
.text
text_compare:
    lw $t0, 8($a0)
    lw $t1, 8($a1)
    subu $v0, $t0, $t1              # if one begins with the other, the shorter is first
    addiu $a0, $a0, 12
    addiu $a1, $a1, 12
    slt $t2, $t0, $t1
    bne $t2, $zero, text_compare_start
    move $t0, $t1
text_compare_start:
    addu $t0, $a0, $t0              # the end of the shorter one
text_compare_next:
    beq $a0, $t0, text_compare_done
    lbu $t2, 0($a0)
    lbu $t3, 0($a1)
    addiu $a0, $a0, 1
    addiu $a1, $a1, 1
    beq $t2, $t3, text_compare_next
    subu $v0, $t2, $t3
text_compare_done:
    jr $ra

# text_equal:   $a0, $a1: the texts            gives $v0: 1 or 0
.globl text_equal
.text
text_equal:
    lw $t0, 8($a0)
    lw $t1, 8($a1)
    bne $t0, $t1, text_equal_no
    move $t9, $ra
    jal text_compare
    move $ra, $t9
    sltiu $v0, $v0, 1
    jr $ra
text_equal_no:
    move $v0, $zero
    jr $ra

# text_has: whether a text contains another.
#   $a0: the text, $a1: what to look for       gives $v0: 1 or 0
.globl text_has
.text
text_has:
    lw $t0, 8($a0)
    lw $t1, 8($a1)
    addiu $a0, $a0, 12
    addiu $a1, $a1, 12
    subu $t0, $t0, $t1
    addu $t0, $a0, $t0              # the last place where it could begin
    addu $t1, $a1, $t1              # the end of what to look for
text_has_place:
    sltu $t2, $t0, $a0
    bne $t2, $zero, text_has_no
    move $t3, $a0
    move $t4, $a1
text_has_letter:
    beq $t4, $t1, text_has_yes
    lbu $t5, 0($t3)
    lbu $t6, 0($t4)
    addiu $t3, $t3, 1
    addiu $t4, $t4, 1
    beq $t5, $t6, text_has_letter
    addiu $a0, $a0, 1
    j text_has_place
text_has_yes:
    li $v0, 1
    jr $ra
text_has_no:
    move $v0, $zero
    jr $ra

# text_get: the letter at a position. Negative positions count from the end.
#   $a0: the text, $a1: the position           gives $v0: a text
.globl text_get
.text
text_get:
    lw $t0, 4($a0)
    bgez $a1, text_get_check
    addu $a1, $a1, $t0
text_get_check:
    sltu $t1, $a1, $t0              # a position that is still negative counts as very large
    beq $t1, $zero, fail_no_item
    addiu $t0, $a0, 12
text_get_next:
    # Skip letters. Bytes like 10xxxxxx belong to the letter before them.
    beq $a1, $zero, text_get_found
    addiu $a1, $a1, -1
text_get_skip:
    addiu $t0, $t0, 1
    lbu $t1, 0($t0)
    andi $t1, $t1, 0xc0
    li $t2, 0x80
    beq $t1, $t2, text_get_skip
    j text_get_next
text_get_found:
    subu $a1, $t0, $a0
    addiu $a1, $a1, -12
    j text_letter

# text_letter: the letter that begins at a certain byte.
#   $a0: the text, $a1: which byte             gives $v0: a text
.globl text_letter
.text
text_letter:
    addu $t0, $a0, $a1
    addiu $t0, $t0, 12
    lbu $t1, 0($t0)
    li $t2, 1
    slti $t3, $t1, 0x80
    bne $t3, $zero, text_letter_make
    li $t2, 2
    slti $t3, $t1, 0xe0
    bne $t3, $zero, text_letter_make
    li $t2, 3
    slti $t3, $t1, 0xf0
    bne $t3, $zero, text_letter_make
    li $t2, 4
text_letter_make:
    move $t4, $ra
    li $a0, 16
    jal allocate
    li $t1, 3
    sw $t1, 0($v0)
    li $t1, 1
    sw $t1, 4($v0)
    sw $t2, 8($v0)
    addu $t2, $t0, $t2
    move $t5, $v0
text_letter_copy:
    lbu $t1, 0($t0)
    sb $t1, 12($t5)
    addiu $t0, $t0, 1
    addiu $t5, $t5, 1
    bne $t0, $t2, text_letter_copy
    jr $t4
