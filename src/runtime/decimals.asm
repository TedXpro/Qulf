# Writing a decimal with up to 15 digits. That is as many as a decimal can keep
# without any of them being wrong, so 0.1 + 0.2 is shown as 0.3.
#
# A decimal is a whole number times a power of two, so it can be written out
# exactly. The digits are kept in groups of four, each in a word of its own.
# Doubling or halving all groups, with what is left over going to the next one,
# is the same as doing it by hand on paper.

# The groups before the decimal point, and those after it.
.globl decimal_groups
.data
.align 2
decimal_groups: .space 320
decimal_point: .space 1120

# One byte for each digit.
.globl decimal_digits
.data
decimal_digits: .space 24

# Room for the finished number. Whole numbers are written from the end.
.globl characters
.data
characters: .space 40
characters_end: .byte 0

.globl infinity_letters
.data
infinity_letters: .ascii "-infinity"

.globl not_a_number_letters
.data
not_a_number_letters: .ascii "not a number"

# append_decimal: adds a decimal.   $a0: the target, $f12: the number
#   $t0: the first group, $t1: the end of the groups, $t8: 10000
.globl append_decimal
.text
append_decimal:
    move $t9, $ra
    mfc1 $v1, $f13                  # sign, exponent and the upper bits
    mfc1 $a1, $f12                  # the lower bits
    li $t8, 10000
    srl $a2, $v1, 20
    andi $a2, $a2, 0x7ff            # the exponent
    sll $a3, $v1, 12
    srl $a3, $a3, 12                # the upper bits
    li $t2, 0x7ff
    beq $a2, $t2, append_decimal_special
    or $t2, $a3, $a1
    or $t2, $t2, $a2
    beq $t2, $zero, append_decimal_zero
    bne $a2, $zero, append_decimal_normal
    li $a2, 1                       # very close to zero: no hidden bit
    j append_decimal_groups
append_decimal_normal:
    lui $t2, 0x10
    or $a3, $a3, $t2                # the bit that is not stored, as it is always 1
append_decimal_groups:
    # Put the 53 bits into groups, 16 bits at a time.
    la $t0, decimal_point
    move $t1, $t0
    move $t3, $zero
    move $t4, $a3
    jal decimal_grow
    li $t3, 16
    srl $t4, $a1, 16
    jal decimal_grow
    li $t3, 16
    andi $t4, $a1, 0xffff
    jal decimal_grow
    addiu $a2, $a2, -1075           # the power of two
append_decimal_larger:
    blez $a2, append_decimal_smaller
    li $t3, 16
    slt $t2, $a2, $t3
    beq $t2, $zero, append_decimal_larger_step
    move $t3, $a2
append_decimal_larger_step:
    subu $a2, $a2, $t3
    move $t4, $zero
    jal decimal_grow
    j append_decimal_larger
append_decimal_smaller:
    beq $a2, $zero, append_decimal_cut
    subu $t3, $zero, $a2
    slti $t2, $t3, 16
    bne $t2, $zero, append_decimal_smaller_step
    li $t3, 16
append_decimal_smaller_step:
    addu $a2, $a2, $t3
    jal decimal_shrink
    j append_decimal_smaller

append_decimal_cut:
    # Write the first five groups as single digits.
    la $t2, decimal_digits
    addiu $t3, $t2, 20
    move $t4, $t0
append_decimal_group:
    move $t5, $zero
    sltu $t6, $t4, $t1
    beq $t6, $zero, append_decimal_split
    lw $t5, 0($t4)
append_decimal_split:
    li $t6, 10
    divu $t5, $t6
    mfhi $t7
    mflo $t5
    sb $t7, 3($t2)
    divu $t5, $t6
    mfhi $t7
    mflo $t5
    sb $t7, 2($t2)
    divu $t5, $t6
    mfhi $t7
    mflo $t5
    sb $t7, 1($t2)
    sb $t5, 0($t2)
    addiu $t2, $t2, 4
    addiu $t4, $t4, 4
    bne $t2, $t3, append_decimal_group

    # $a1: the first digit that is not 0, $a2: how many digits come before the point
    la $a1, decimal_digits
    la $a2, decimal_point
    subu $a2, $a2, $t0              # 4 bytes and 4 digits for each group
append_decimal_skip:
    lbu $t2, 0($a1)
    bne $t2, $zero, append_decimal_round
    addiu $a1, $a1, 1
    addiu $a2, $a2, -1
    j append_decimal_skip
append_decimal_round:
    lbu $t2, 15($a1)
    slti $t2, $t2, 5
    bne $t2, $zero, append_decimal_trim
    addiu $t3, $a1, 14
append_decimal_carry:
    lbu $t2, 0($t3)
    addiu $t2, $t2, 1
    li $t4, 10
    bne $t2, $t4, append_decimal_carried
    sb $zero, 0($t3)
    addiu $t3, $t3, -1
    sltu $t4, $t3, $a1
    beq $t4, $zero, append_decimal_carry
    li $t2, 1                       # 999... became 1000...
    addiu $t3, $t3, 1
    addiu $a2, $a2, 1
append_decimal_carried:
    sb $t2, 0($t3)
append_decimal_trim:
    li $a3, 15                      # how many digits are left
append_decimal_trim_next:
    addu $t2, $a1, $a3
    lbu $t2, -1($t2)
    bne $t2, $zero, append_decimal_write
    addiu $a3, $a3, -1
    j append_decimal_trim_next

append_decimal_write:
    la $t0, characters              # where the next letter goes
    bgez $v1, append_decimal_form
    li $t2, 45                      # -
    sb $t2, 0($t0)
    addiu $t0, $t0, 1
append_decimal_form:
    # Very large and very small numbers are written like 1.5e+20.
    slti $t2, $a2, -3
    bne $t2, $zero, append_decimal_power
    slti $t2, $a2, 17
    beq $t2, $zero, append_decimal_power
    move $t1, $zero                 # the position of the next digit
    blez $a2, append_decimal_small
append_decimal_front:
    jal decimal_digit
    bne $t1, $a2, append_decimal_front
    li $t2, 46                      # .
    sb $t2, 0($t0)
    addiu $t0, $t0, 1
append_decimal_back:
    jal decimal_digit
    slt $t2, $t1, $a3
    bne $t2, $zero, append_decimal_back
    j append_decimal_finish
append_decimal_small:
    li $t2, 48                      # 0
    sb $t2, 0($t0)
    li $t2, 46                      # .
    sb $t2, 1($t0)
    addiu $t0, $t0, 2
append_decimal_zeros:
    beq $a2, $zero, append_decimal_back
    li $t2, 48
    sb $t2, 0($t0)
    addiu $t0, $t0, 1
    addiu $a2, $a2, 1
    j append_decimal_zeros

append_decimal_power:
    move $t1, $zero
    jal decimal_digit
    beq $t1, $a3, append_decimal_exponent
    li $t2, 46                      # .
    sb $t2, 0($t0)
    addiu $t0, $t0, 1
append_decimal_power_digits:
    jal decimal_digit
    bne $t1, $a3, append_decimal_power_digits
append_decimal_exponent:
    li $t2, 101                     # e
    sb $t2, 0($t0)
    li $t2, 43                      # +
    addiu $a2, $a2, -1
    bgez $a2, append_decimal_exponent_sign
    li $t2, 45                      # -
    subu $a2, $zero, $a2
append_decimal_exponent_sign:
    sb $t2, 1($t0)
    addiu $t0, $t0, 2
    li $t2, 100
    divu $a2, $t2
    mflo $t2
    mfhi $a2
    beq $t2, $zero, append_decimal_exponent_tens
    addiu $t2, $t2, 48
    sb $t2, 0($t0)
    addiu $t0, $t0, 1
append_decimal_exponent_tens:
    li $t2, 10
    divu $a2, $t2
    mflo $t2
    addiu $t2, $t2, 48
    sb $t2, 0($t0)
    mfhi $t2
    addiu $t2, $t2, 48
    sb $t2, 1($t0)
    addiu $t0, $t0, 2
append_decimal_finish:
    la $a1, characters
    subu $a2, $t0, $a1
    move $ra, $t9
    j append_ascii

append_decimal_zero:
    la $t0, characters
    li $t2, 48                      # 0
    sb $t2, 0($t0)
    sb $t2, 2($t0)
    li $t2, 46                      # .
    sb $t2, 1($t0)
    addiu $t0, $t0, 3
    j append_decimal_finish
append_decimal_special:
    move $ra, $t9
    or $t2, $a3, $a1
    bne $t2, $zero, append_decimal_not_a_number
    la $a1, infinity_letters
    li $a2, 9
    bltz $v1, append_ascii
    addiu $a1, $a1, 1
    li $a2, 8
    j append_ascii
append_decimal_not_a_number:
    la $a1, not_a_number_letters
    li $a2, 12
    j append_ascii

# decimal_digit: writes digit number $t1, or 0 if there are not that many.
.globl decimal_digit
.text
decimal_digit:
    li $t2, 48
    slt $t3, $t1, $a3
    beq $t3, $zero, decimal_digit_write
    addu $t3, $a1, $t1
    lbu $t3, 0($t3)
    addu $t2, $t2, $t3
decimal_digit_write:
    sb $t2, 0($t0)
    addiu $t0, $t0, 1
    addiu $t1, $t1, 1
    jr $ra

# decimal_grow: doubles the number $t3 times and adds $t4. Only for numbers that
# have nothing after the point.
.globl decimal_grow
.text
decimal_grow:
    move $t5, $t1
decimal_grow_next:
    beq $t5, $t0, decimal_grow_carry
    addiu $t5, $t5, -4
    lw $t6, 0($t5)
    sllv $t6, $t6, $t3
    addu $t6, $t6, $t4
    divu $t6, $t8
    mfhi $t6
    mflo $t4
    sw $t6, 0($t5)
    j decimal_grow_next
decimal_grow_carry:
    beq $t4, $zero, decimal_grow_done
    divu $t4, $t8
    mfhi $t6
    mflo $t4
    addiu $t0, $t0, -4
    sw $t6, 0($t0)
    j decimal_grow_carry
decimal_grow_done:
    jr $ra

# decimal_shrink: halves the number $t3 times.
.globl decimal_shrink
.text
decimal_shrink:
    move $t5, $t0
    move $t4, $zero                 # what is left over from the group before
decimal_shrink_next:
    bne $t5, $t1, decimal_shrink_group
    beq $t4, $zero, decimal_shrink_front
    sw $zero, 0($t1)                # one more group after the point
    addiu $t1, $t1, 4
decimal_shrink_group:
    multu $t4, $t8
    mflo $t6
    lw $t7, 0($t5)
    addu $t6, $t6, $t7
    srlv $t7, $t6, $t3
    sw $t7, 0($t5)
    sllv $t7, $t7, $t3
    subu $t4, $t6, $t7
    addiu $t5, $t5, 4
    j decimal_shrink_next
decimal_shrink_front:
    lw $t6, 0($t0)
    bne $t6, $zero, decimal_shrink_done
    addiu $t0, $t0, 4
    j decimal_shrink_front
decimal_shrink_done:
    jr $ra
