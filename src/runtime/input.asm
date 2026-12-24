# Reading what someone types.

.globl input_byte
.data
input_byte: .byte 0

# read_line: a line of input, without its end.          gives $v0: a text
.globl read_line
.text
read_line:
    addiu $sp, $sp, -8
    sw $ra, 0($sp)
    jal read_line_inner
    lw $ra, 0($sp)
    addiu $sp, $sp, 8
    beq $v0, $zero, fail_no_input
    jr $ra

# read_line_inner: the same, but gives 0 if there is no more input.
.globl read_line_inner
.text
read_line_inner:
    addiu $sp, $sp, -16
    sw $ra, 0($sp)
    sw $s0, 4($sp)
    sw $s1, 8($sp)
    jal start_text
    move $s0, $v0
    move $s1, $zero                 # 1 as soon as anything was read
read_line_inner_next:
    li $v0, 14
    li $a0, 0
    la $a1, input_byte
    li $a2, 1
    syscall
    blez $v0, read_line_inner_end
    li $s1, 1
    lbu $t0, input_byte
    li $t1, 10                      # the end of the line
    beq $t0, $t1, read_line_inner_done
    li $t1, 13                      # Windows puts this before it
    beq $t0, $t1, read_line_inner_next
    andi $t0, $t0, 0xc0
    xori $t0, $t0, 0x80             # 0 if this byte belongs to the letter before it
    sltu $a3, $zero, $t0
    move $a0, $s0
    la $a1, input_byte
    li $a2, 1
    jal append_bytes
    move $s0, $v0
    j read_line_inner_next
read_line_inner_end:
    bne $s1, $zero, read_line_inner_done
    move $s0, $zero
read_line_inner_done:
    move $v0, $s0
    lw $ra, 0($sp)
    lw $s0, 4($sp)
    lw $s1, 8($sp)
    addiu $sp, $sp, 16
    jr $ra

# read_number: asks until it gets a number.
#   $a0: the question, or 0  gives $v0: an object
.globl read_number
.text
read_number:
    addiu $sp, $sp, -8
    sw $ra, 0($sp)
    sw $a0, 4($sp)
read_number_ask:
    lw $a1, 4($sp)
    beq $a1, $zero, read_number_read
    move $a0, $zero
    jal append_text
read_number_read:
    jal read_line_inner
    beq $v0, $zero, read_number_nothing
    move $a0, $v0
    jal parse_number
    bne $v0, $zero, read_number_done
    move $a0, $zero
    la $a1, text_try_again
    jal append_text
    j read_number_ask
read_number_nothing:
    lw $ra, 0($sp)
    j fail_no_input
read_number_done:
    lw $ra, 0($sp)
    addiu $sp, $sp, 8
    jr $ra
