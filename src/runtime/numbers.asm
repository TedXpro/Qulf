# Numbers. A Whole fits in a register and a Decimal in a pair of floating point
# registers. As objects they are [1, value] and [2, 0, value].

# label_whole, label_decimal: turn a number into an object.
#   $a0 or $f12: the number                   gives $v0: the object
.globl label_whole
.text
label_whole:
    move $t0, $a0
    move $t1, $ra
    li $a0, 8
    jal allocate
    li $t2, 1
    sw $t2, 0($v0)
    sw $t0, 4($v0)
    jr $t1

.globl label_decimal
.text
label_decimal:
    move $t1, $ra
    li $a0, 16
    jal allocate
    li $t2, 2
    sw $t2, 0($v0)
    sdc1 $f12, 8($v0)
    jr $t1

# to_decimal: the value of a Whole or Decimal object as a decimal.
#   $a0: the object                           gives $f0
.globl to_decimal
.text
to_decimal:
    lw $t0, 0($a0)
    li $t1, 1
    beq $t0, $t1, to_decimal_whole
    ldc1 $f0, 8($a0)
    jr $ra
to_decimal_whole:
    lw $t0, 4($a0)
    mtc1 $t0, $f0
    cvt.d.w $f0, $f0
    jr $ra

# both_to_decimals: $a0 and $a1 become $f12 and $f14.
.globl both_to_decimals
.text
both_to_decimals:
    move $t6, $ra
    jal to_decimal
    mov.d $f12, $f0
    move $a0, $a1
    jal to_decimal
    mov.d $f14, $f0
    jr $t6

# number_add, number_subtract, number_multiply, number_remainder: for numbers
# that can be a Whole or a Decimal. Two wholes give a Whole.
#   $a0, $a1: the objects                     gives $v0: an object
.globl number_add
.text
number_add:
    lw $t0, 0($a0)
    lw $t1, 0($a1)
    addu $t0, $t0, $t1
    li $t1, 2                       # 1 + 1: both are a Whole
    bne $t0, $t1, number_add_decimals
    lw $a0, 4($a0)
    lw $a1, 4($a1)
    add $a0, $a0, $a1               # stops the program if it is too large
    j label_whole
number_add_decimals:
    move $t7, $ra
    jal both_to_decimals
    move $ra, $t7
    add.d $f12, $f12, $f14
    j label_decimal

.globl number_subtract
.text
number_subtract:
    lw $t0, 0($a0)
    lw $t1, 0($a1)
    addu $t0, $t0, $t1
    li $t1, 2
    bne $t0, $t1, number_subtract_decimals
    lw $a0, 4($a0)
    lw $a1, 4($a1)
    sub $a0, $a0, $a1
    j label_whole
number_subtract_decimals:
    move $t7, $ra
    jal both_to_decimals
    move $ra, $t7
    sub.d $f12, $f12, $f14
    j label_decimal

.globl number_multiply
.text
number_multiply:
    lw $t0, 0($a0)
    lw $t1, 0($a1)
    addu $t0, $t0, $t1
    li $t1, 2
    bne $t0, $t1, number_multiply_decimals
    lw $a0, 4($a0)
    lw $a1, 4($a1)
    mult $a0, $a1
    mflo $a0
    mfhi $t0
    sra $t1, $a0, 31                # the upper half must only repeat the sign
    bne $t0, $t1, fail_too_large
    j label_whole
number_multiply_decimals:
    move $t7, $ra
    jal both_to_decimals
    move $ra, $t7
    mul.d $f12, $f12, $f14
    j label_decimal

.globl number_remainder
.text
number_remainder:
    lw $t0, 0($a0)
    lw $t1, 0($a1)
    addu $t0, $t0, $t1
    li $t1, 2
    bne $t0, $t1, number_remainder_decimals
    lw $a0, 4($a0)
    lw $a1, 4($a1)
    beq $a1, $zero, fail_zero
    div $a0, $a1
    mfhi $a0
    beq $a0, $zero, number_remainder_done
    xor $t0, $a0, $a1               # the result has the sign of the divisor
    bgez $t0, number_remainder_done
    addu $a0, $a0, $a1
number_remainder_done:
    j label_whole
number_remainder_decimals:
    move $t7, $ra
    jal both_to_decimals
    move $ra, $t7
    mtc1 $zero, $f2
    mtc1 $zero, $f3
    c.eq.d $f14, $f2
    bc1t fail_zero
    jal remainder_of
    move $ra, $t7
    mov.d $f12, $f0
    j label_decimal

# decimal_remainder: $f12 % $f14              gives $f0
.globl decimal_remainder
.text
decimal_remainder:
    mtc1 $zero, $f2
    mtc1 $zero, $f3
    c.eq.d $f14, $f2
    bc1t fail_zero
    j remainder_of

.globl remainder_of
.text
remainder_of:
    move $t6, $ra
    mov.d $f8, $f12
    div.d $f12, $f12, $f14
    jal floor_of
    mul.d $f0, $f0, $f14
    sub.d $f0, $f8, $f0
    # Rounding can leave a tiny result on the wrong side of zero.
    mtc1 $zero, $f2
    mtc1 $zero, $f3
    mul.d $f4, $f0, $f14
    c.lt.d $f4, $f2
    bc1f remainder_of_done
    mov.d $f0, $f2
remainder_of_done:
    jr $t6

# decimal_divide_down: $f12 // $f14           gives $v0
.globl decimal_divide_down
.text
decimal_divide_down:
    mtc1 $zero, $f2
    mtc1 $zero, $f3
    c.eq.d $f14, $f2
    bc1t fail_zero
    move $t6, $ra
    div.d $f12, $f12, $f14
    jal floor_of
    move $ra, $t6
    ldc1 $f2, smallest_whole
    c.le.d $f2, $f0
    bc1f fail_too_large
    ldc1 $f2, largest_whole
    c.le.d $f0, $f2
    bc1f fail_too_large
    cvt.w.d $f0, $f0
    mfc1 $v0, $f0
    jr $ra

# round_down: the largest whole number that is not above $f12. Numbers that are
# too large become the largest one there is.          gives $v0
.globl round_down
.text
round_down:
    move $t6, $ra
    jal floor_of
    move $ra, $t6
    ldc1 $f2, smallest_whole
    c.le.d $f2, $f0
    bc1t round_down_not_small
    mov.d $f0, $f2
round_down_not_small:
    ldc1 $f2, largest_whole
    c.le.d $f0, $f2
    bc1t round_down_not_large
    mov.d $f0, $f2
round_down_not_large:
    cvt.w.d $f0, $f0
    mfc1 $v0, $f0
    jr $ra

.globl smallest_whole
.data
.align 3
smallest_whole: .word 0, 0xc1e00000            # -2147483648.0

.globl largest_whole
.data
.align 3
largest_whole: .word 0xffc00000, 0x41dfffff    # 2147483647.0

# floor_of: rounds $f12 down                  gives $f0
# A decimal has 52 bits after the point. Adding 2^52 leaves no room for them,
# so the processor rounds them away, and subtracting it again gives a whole number.
.globl floor_of
.text
floor_of:
    lui $t0, 0x4330
    mtc1 $zero, $f2
    mtc1 $t0, $f3                   # 2^52
    abs.d $f0, $f12
    c.lt.d $f0, $f2
    bc1f floor_of_large
    mtc1 $zero, $f4
    mtc1 $zero, $f5
    c.lt.d $f12, $f4
    bc1t floor_of_negative
    add.d $f0, $f12, $f2
    sub.d $f0, $f0, $f2
    j floor_of_fix
floor_of_negative:
    sub.d $f0, $f12, $f2
    add.d $f0, $f0, $f2
floor_of_fix:
    c.le.d $f0, $f12                # it may have been rounded up
    bc1t floor_of_done
    lui $t0, 0x3ff0
    mtc1 $t0, $f5                   # 1.0
    sub.d $f0, $f0, $f4
floor_of_done:
    jr $ra
floor_of_large:
    mov.d $f0, $f12                 # so large that it is whole already
    jr $ra

# text_to_number: Number("...")               gives $v0: an object
#   $a0: the text
.globl text_to_number
.text
text_to_number:
    move $t7, $ra
    jal parse_number
    move $ra, $t7
    bne $v0, $zero, text_to_number_done
    la $v1, message_notANumber
    j fail
text_to_number_done:
    jr $ra

# to_number: the same, for something that may already be a number.
.globl to_number
.text
to_number:
    lw $t0, 0($a0)
    li $t1, 3
    beq $t0, $t1, text_to_number
    move $v0, $a0
    jr $ra

# parse_number: reads a text such as "-3.5".
#   $a0: the text            gives $v0: an object, or 0 if it is not a number
# Does not change $t7.
.globl parse_number
.text
parse_number:
    lw $t2, 8($a0)
    addiu $t1, $a0, 12              # the next letter
    addu $t2, $t1, $t2              # the end
    li $t9, 33                      # everything below is a space
parse_number_front:
    beq $t1, $t2, parse_number_bad
    lbu $t6, 0($t1)
    sltu $t0, $t6, $t9
    beq $t0, $zero, parse_number_back
    addiu $t1, $t1, 1
    j parse_number_front
parse_number_back:
    lbu $t6, -1($t2)
    sltu $t0, $t6, $t9
    beq $t0, $zero, parse_number_sign
    addiu $t2, $t2, -1
    j parse_number_back
parse_number_sign:
    move $t3, $zero                 # 1 if it is negative
    move $t4, $zero                 # how many digits
    li $t5, -1                      # how many of them after the point
    mtc1 $zero, $f12
    mtc1 $zero, $f13
    ldc1 $f4, ten
    ldc1 $f8, enough_digits
    lbu $t6, 0($t1)
    li $t0, 43                      # +
    beq $t6, $t0, parse_number_signed
    li $t0, 45                      # -
    bne $t6, $t0, parse_number_next
    li $t3, 1
parse_number_signed:
    addiu $t1, $t1, 1
parse_number_next:
    beq $t1, $t2, parse_number_end
    lbu $t6, 0($t1)
    addiu $t1, $t1, 1
    li $t0, 46                      # .
    bne $t6, $t0, parse_number_digit
    bgez $t5, parse_number_bad      # a second point
    move $t5, $zero
    j parse_number_next
parse_number_digit:
    addiu $t6, $t6, -48
    sltiu $t0, $t6, 10
    beq $t0, $zero, parse_number_bad
    addiu $t4, $t4, 1
    bltz $t5, parse_number_use
    c.lt.d $f12, $f8                # more digits after the point change nothing
    bc1f parse_number_next
    addiu $t5, $t5, 1
parse_number_use:
    mul.d $f12, $f12, $f4
    mtc1 $t6, $f6
    cvt.d.w $f6, $f6
    add.d $f12, $f12, $f6
    j parse_number_next
parse_number_end:
    beq $t4, $zero, parse_number_bad
    bgez $t5, parse_number_decimal
    beq $t3, $zero, parse_number_fits
    neg.d $f12, $f12
parse_number_fits:
    ldc1 $f2, smallest_whole
    c.le.d $f2, $f12
    bc1f parse_number_large
    ldc1 $f2, largest_whole
    c.le.d $f12, $f2
    bc1f parse_number_large
    cvt.w.d $f12, $f12
    mfc1 $a0, $f12
    j label_whole
parse_number_decimal:
    lui $t0, 0x3ff0
    mtc1 $zero, $f6
    mtc1 $t0, $f7                   # 1.0
parse_number_scale:
    beq $t5, $zero, parse_number_scaled
    mul.d $f6, $f6, $f4
    addiu $t5, $t5, -1
    j parse_number_scale
parse_number_scaled:
    div.d $f12, $f12, $f6
    beq $t3, $zero, parse_number_large
    neg.d $f12, $f12
parse_number_large:
    j label_decimal
parse_number_bad:
    move $v0, $zero
    jr $ra

.globl ten
.data
.align 3
ten: .word 0, 0x40240000                        # 10.0

.globl enough_digits
.data
.align 3
enough_digits: .word 0x85d8a000, 0x43763457     # 10^17
