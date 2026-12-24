# Turning values into text. Every routine here adds something to a target, which
# is a text that is still growing, or 0 for the screen. So printing and joining
# text are the same work.

# start_text: a new empty text that can grow.          gives $v0
.globl start_text
.text
start_text:
    move $t1, $ra
    li $a0, 12
    jal allocate
    li $t0, 3
    sw $t0, 0($v0)
    jr $t1

# append_bytes: everything else ends up here.
#   $a0: the target, $a1: where the bytes are, $a2: how many, $a3: how many letters
#   gives $v0: the target, which may have moved
.globl append_bytes
.text
append_bytes:
    bne $a0, $zero, append_bytes_text
    beq $a2, $zero, append_bytes_none
    li $v0, 15
    li $a0, 1
    syscall
append_bytes_none:
    move $v0, $zero
    jr $ra
append_bytes_text:
    move $t7, $ra
    move $t0, $a0
append_bytes_retry:
    lw $t1, 8($t0)
    addiu $t2, $t0, 12
    addu $t2, $t2, $t1              # where the new bytes go
    addu $t3, $t2, $a2              # where they end
    addiu $t4, $t2, 7
    srl $t4, $t4, 3
    sll $t4, $t4, 3                 # the end of the memory this text has
    subu $a0, $t3, $t4
    blez $a0, append_bytes_copy     # there is enough room left
    lw $t5, heap_next
    bne $t4, $t5, append_bytes_move
    jal allocate                    # nothing comes after it, so it can just grow
append_bytes_copy:
    addu $t1, $t1, $a2
    sw $t1, 8($t0)
    lw $t1, 4($t0)
    addu $t1, $t1, $a3
    sw $t1, 4($t0)
append_bytes_loop:
    beq $t2, $t3, append_bytes_done
    lbu $t1, 0($a1)
    sb $t1, 0($t2)
    addiu $a1, $a1, 1
    addiu $t2, $t2, 1
    j append_bytes_loop
append_bytes_done:
    move $v0, $t0
    jr $t7
append_bytes_move:
    # Something was made after this text. Copy it to the end of the memory.
    addiu $a0, $t1, 12
    jal allocate
    move $t5, $v0
    addiu $t1, $t1, 12
    addu $t1, $t0, $t1
append_bytes_move_loop:
    lw $t4, 0($t0)
    sw $t4, 0($v0)
    addiu $t0, $t0, 4
    addiu $v0, $v0, 4
    sltu $t4, $t0, $t1
    bne $t4, $zero, append_bytes_move_loop
    move $t0, $t5
    j append_bytes_retry

# append_text: adds a text.   $a0: the target, $a1: the text
.globl append_text
.text
append_text:
    lw $a2, 8($a1)
    lw $a3, 4($a1)
    addiu $a1, $a1, 12
    j append_bytes

# write_text: shows the text $a0 on the screen. The same as append_text with 0, but
# it needs no memory, so small programs stay small.
.globl write_text
.text
write_text:
    lw $a2, 8($a0)
    addiu $a1, $a0, 12
    li $a0, 1
    li $v0, 15
    syscall
    jr $ra

# write_whole: shows the whole number $a0 on the screen.
.globl write_whole
.text
write_whole:
    move $t9, $ra
    move $a1, $a0
    jal whole_digits
    li $a0, 1
    li $v0, 15
    syscall
    jr $t9

# append_ascii: adds letters that take one byte each.
#   $a0: the target, $a1: where they are, $a2: how many
.globl append_ascii
.text
append_ascii:
    move $a3, $a2
    j append_bytes

# append_whole: adds a whole number.   $a0: the target, $a1: the number
.globl append_whole
.text
append_whole:
    move $t9, $ra
    jal whole_digits
    move $ra, $t9
    j append_ascii

# whole_digits: writes $a1 as digits.   gives $a1: where they are, $a2: how many
.globl whole_digits
.text
whole_digits:
    la $t0, characters_end
    move $t1, $a1
    bgez $a1, whole_digits_next
    subu $t1, $zero, $a1
whole_digits_next:
    li $t2, 10
    divu $t1, $t2
    mfhi $t3
    mflo $t1
    addiu $t3, $t3, 48
    addiu $t0, $t0, -1
    sb $t3, 0($t0)
    bne $t1, $zero, whole_digits_next
    bgez $a1, whole_digits_done
    li $t3, 45                      # -
    addiu $t0, $t0, -1
    sb $t3, 0($t0)
whole_digits_done:
    move $a1, $t0
    la $t0, characters_end
    subu $a2, $t0, $a1
    jr $ra

# append_value: adds a value of any kind.   $a0: the target, $a1: the object
.globl append_value
.text
append_value:
    la $t9, append_inner
    j with_site

.globl append_inner
.text
append_inner:
    lw $t0, 0($a1)
    li $t1, 3
    beq $t0, $t1, append_text
    li $t1, 1
    beq $t0, $t1, append_inner_whole
    li $t1, 2
    beq $t0, $t1, append_inner_decimal
    li $t1, 4
    beq $t0, $t1, append_inner_bool
    li $t1, 5
    beq $t0, $t1, append_list
    li $t1, 6
    beq $t0, $t1, append_dictionary
    j append_object
append_inner_whole:
    lw $a1, 4($a1)
    j append_whole
append_inner_decimal:
    ldc1 $f12, 8($a1)
    j append_decimal
append_inner_bool:
    lw $t0, 4($a1)
    la $a1, text_true
    bne $t0, $zero, append_text
    la $a1, text_false
    j append_text

# append_item: like append_inner, but with quotes around texts.
.globl append_item
.text
append_item:
    lw $t0, 0($a1)
    li $t1, 3
    bne $t0, $t1, append_inner
    addiu $sp, $sp, -8
    sw $ra, 0($sp)
    sw $a1, 4($sp)
    la $a1, symbols+8
    li $a2, 1
    jal append_ascii
    move $a0, $v0
    lw $a1, 4($sp)
    jal append_text
    move $a0, $v0
    la $a1, symbols+8
    li $a2, 1
    lw $ra, 0($sp)
    addiu $sp, $sp, 8
    j append_ascii

.globl symbols
.data
symbols: .ascii "[], {}: \"()"

.globl append_list
.text
append_list:
    addiu $sp, $sp, -16
    sltu $t0, $sp, $gp
    bne $t0, $zero, fail_deep
    sw $ra, 0($sp)
    sw $s0, 4($sp)
    sw $s1, 8($sp)
    move $s0, $a1
    move $s1, $zero                 # the position
    la $a1, symbols
    li $a2, 1
    jal append_ascii
append_list_next:
    move $a0, $v0
    lw $t0, 4($s0)
    beq $s1, $t0, append_list_end
    beq $s1, $zero, append_list_item
    la $a1, symbols+2
    li $a2, 2
    jal append_ascii
    move $a0, $v0
append_list_item:
    lw $t0, 12($s0)
    sll $t1, $s1, 2
    addu $t0, $t0, $t1
    lw $a1, 0($t0)
    jal append_item
    addiu $s1, $s1, 1
    j append_list_next
append_list_end:
    la $a1, symbols+1
    li $a2, 1
    lw $ra, 0($sp)
    lw $s0, 4($sp)
    lw $s1, 8($sp)
    addiu $sp, $sp, 16
    j append_ascii

.globl append_dictionary
.text
append_dictionary:
    addiu $sp, $sp, -24
    sltu $t0, $sp, $gp
    bne $t0, $zero, fail_deep
    sw $ra, 0($sp)
    sw $s0, 4($sp)
    sw $s1, 8($sp)
    sw $s2, 12($sp)
    move $s0, $a1
    move $s1, $zero                 # the position
    la $a1, symbols+4
    li $a2, 1
    jal append_ascii
    move $s2, $v0                   # the target
append_dictionary_next:
    move $a0, $s0
    move $a1, $s1
    jal dictionary_next
    bltz $v0, append_dictionary_end
    beq $s1, $zero, append_dictionary_entry
    move $s1, $v0
    move $a0, $s2
    la $a1, symbols+2
    li $a2, 2
    jal append_ascii
    move $s2, $v0
    move $v0, $s1
append_dictionary_entry:
    move $s1, $v0
    move $a0, $s0
    move $a1, $s1
    jal dictionary_key
    move $a0, $s2
    move $a1, $v0
    jal append_item
    move $a0, $v0
    la $a1, symbols+6
    li $a2, 2
    jal append_ascii
    move $s2, $v0
    move $a0, $s0
    move $a1, $s1
    jal dictionary_value
    move $a0, $s2
    move $a1, $v0
    jal append_item
    move $s2, $v0
    addiu $s1, $s1, 1
    j append_dictionary_next
append_dictionary_end:
    move $a0, $s2
    la $a1, symbols+5
    li $a2, 1
    lw $ra, 0($sp)
    lw $s0, 4($sp)
    lw $s1, 8($sp)
    lw $s2, 12($sp)
    addiu $sp, $sp, 24
    j append_ascii

# append_object: uses the `text` method of the class if it has one. Otherwise
# the object looks like Person(name: "Sara", age: 21).
# A class is [name, parent, how many fields, text method, names of the fields].
.globl append_object
.text
append_object:
    addiu $sp, $sp, -24
    sltu $t0, $sp, $gp
    bne $t0, $zero, fail_deep
    sw $ra, 0($sp)
    sw $s0, 4($sp)
    sw $s1, 8($sp)
    sw $s2, 12($sp)
    lw $s1, 0($a1)                  # the class
    lw $t9, 12($s1)
    beq $t9, $zero, append_object_fields
    move $s0, $a0
    move $a0, $a1
    jalr $t9
    move $a0, $s0
    move $a1, $v0
    lw $ra, 0($sp)
    lw $s0, 4($sp)
    lw $s1, 8($sp)
    lw $s2, 12($sp)
    addiu $sp, $sp, 24
    j append_text
append_object_fields:
    move $s0, $a1
    move $s2, $zero                 # the position
    lw $a1, 0($s1)
    jal append_text
    move $a0, $v0
    la $a1, symbols+9
    li $a2, 1
    jal append_ascii
append_object_next:
    move $a0, $v0
    lw $t0, 8($s1)
    beq $s2, $t0, append_object_end
    beq $s2, $zero, append_object_field
    la $a1, symbols+2
    li $a2, 2
    jal append_ascii
    move $a0, $v0
append_object_field:
    sll $t1, $s2, 2
    addu $t0, $s1, $t1
    lw $a1, 16($t0)
    jal append_text
    move $a0, $v0
    la $a1, symbols+6
    li $a2, 2
    jal append_ascii
    move $a0, $v0
    sll $t1, $s2, 2
    addu $t0, $s0, $t1
    lw $a1, 4($t0)
    jal append_item
    addiu $s2, $s2, 1
    j append_object_next
append_object_end:
    la $a1, symbols+10
    li $a2, 1
    lw $ra, 0($sp)
    lw $s0, 4($sp)
    lw $s1, 8($sp)
    lw $s2, 12($sp)
    addiu $sp, $sp, 24
    j append_ascii
