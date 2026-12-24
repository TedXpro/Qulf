# A dictionary is [6, how many keys, how many entries, how many fit, where the
# entries are, where the table is].
#
# Entries are [hash, key, value], in the order they were added. A removed one
# keeps its place, with 0 as its key. The table finds an entry quickly: the hash
# of a key, a number made from it, says where in the table to begin looking. The
# table has twice as many places as there can be entries, and holds their numbers,
# counted from 1. A 0 means that the key is not there.

# new_dictionary: an empty dictionary.         gives $v0
.globl new_dictionary
.text
new_dictionary:
    move $t1, $ra
    li $a0, 184                     # 24 + room for 8 entries + a table with 16 places
    jal allocate
    li $t0, 6
    sw $t0, 0($v0)
    li $t0, 8
    sw $t0, 12($v0)
    addiu $t0, $v0, 24
    sw $t0, 16($v0)
    addiu $t0, $v0, 120
    sw $t0, 20($v0)
    jr $t1

# hash_of: a number made from a key. Equal keys give the same number.
#   $a0: the key             gives $v0
.globl hash_of
.text
hash_of:
    lw $t0, 0($a0)
    li $t1, 3
    beq $t0, $t1, hash_of_text
    li $t1, 2
    beq $t0, $t1, hash_of_decimal
    lw $v0, 4($a0)
    j hash_of_mix
hash_of_decimal:
    # 2.0 equals 2, so it needs the same hash.
    ldc1 $f0, 8($a0)
    cvt.w.d $f2, $f0
    mfc1 $v0, $f2
    cvt.d.w $f2, $f2
    c.eq.d $f0, $f2
    bc1t hash_of_mix
    lw $v0, 8($a0)
    lw $t0, 12($a0)
    xor $v0, $v0, $t0
    j hash_of_mix
hash_of_text:
    move $v0, $zero
    lw $t0, 8($a0)
    addiu $a0, $a0, 12
    addu $t0, $a0, $t0
hash_of_next:
    beq $a0, $t0, hash_of_mix
    lbu $t1, 0($a0)
    sll $t2, $v0, 5
    subu $v0, $t2, $v0              # 31 times
    addu $v0, $v0, $t1
    addiu $a0, $a0, 1
    j hash_of_next
hash_of_mix:
    li $t1, 0x9e3779b1              # spreads numbers that are close together
    multu $v0, $t1
    mflo $v0
    srl $t1, $v0, 15
    xor $v0, $v0, $t1
    jr $ra

# dictionary_find: looks for a key.
#   $a0: the dictionary, $a1: the key
#   gives $v0: the entry, or 0. Then $v1 is the free place in the table, and
#   $a3 is the hash. $a0 and $a1 stay the same.
.globl dictionary_find
.text
dictionary_find:
    addiu $sp, $sp, -32
    sw $ra, 0($sp)
    sw $s0, 4($sp)
    sw $s1, 8($sp)
    sw $s2, 12($sp)
    sw $s3, 16($sp)
    sw $a2, 20($sp)
    move $s0, $a0
    move $s1, $a1
    move $a0, $a1
    jal hash_of
    move $s2, $v0                   # the hash
    move $s3, $v0                   # the place in the table
dictionary_find_next:
    lw $t0, 12($s0)
    sll $t0, $t0, 1
    addiu $t0, $t0, -1
    and $s3, $s3, $t0               # after the last place comes the first
    lw $t1, 20($s0)
    sll $t2, $s3, 2
    addu $v1, $t1, $t2
    lw $t3, 0($v1)
    beq $t3, $zero, dictionary_find_nothing
    addiu $t3, $t3, -1
    li $t4, 12
    mul $t3, $t3, $t4
    lw $t4, 16($s0)
    addu $t3, $t4, $t3              # the entry
    addiu $s3, $s3, 1
    lw $t4, 0($t3)
    bne $t4, $s2, dictionary_find_next
    lw $a0, 4($t3)
    beq $a0, $zero, dictionary_find_next
    sw $t3, 24($sp)
    move $a1, $s1
    jal equal_inner
    lw $t3, 24($sp)
    beq $v0, $zero, dictionary_find_next
    move $v0, $t3
    j dictionary_find_done
dictionary_find_nothing:
    move $v0, $zero
dictionary_find_done:
    move $a0, $s0
    move $a1, $s1
    move $a3, $s2
    lw $ra, 0($sp)
    lw $s0, 4($sp)
    lw $s1, 8($sp)
    lw $s2, 12($sp)
    lw $s3, 16($sp)
    lw $a2, 20($sp)
    addiu $sp, $sp, 32
    jr $ra

# dictionary_get: the value of a key.   $a0: the dictionary, $a1: the key
.globl dictionary_get
.text
dictionary_get:
    addiu $sp, $sp, -8
    sw $ra, 0($sp)
    jal dictionary_find
    lw $ra, 0($sp)
    addiu $sp, $sp, 8
    beq $v0, $zero, fail_no_key
    lw $v0, 8($v0)
    jr $ra

# dictionary_get_or: the same, but gives $a2 if the key is missing.
.globl dictionary_get_or
.text
dictionary_get_or:
    addiu $sp, $sp, -8
    sw $ra, 0($sp)
    jal dictionary_find
    lw $ra, 0($sp)
    addiu $sp, $sp, 8
    beq $v0, $zero, dictionary_get_or_other
    lw $v0, 8($v0)
    jr $ra
dictionary_get_or_other:
    move $v0, $a2
    jr $ra

# dictionary_has: whether there is such a key.          gives $v0: 1 or 0
.globl dictionary_has
.text
dictionary_has:
    lw $t0, 0($a1)
    sltiu $t0, $t0, 5
    beq $t0, $zero, dictionary_has_done     # only simple values can be keys
    addiu $sp, $sp, -8
    sw $ra, 0($sp)
    jal dictionary_find
    lw $ra, 0($sp)
    addiu $sp, $sp, 8
    sltu $t0, $zero, $v0
dictionary_has_done:
    move $v0, $t0
    jr $ra

# dictionary_remove: removes a key.   $a0: the dictionary, $a1: the key
.globl dictionary_remove
.text
dictionary_remove:
    addiu $sp, $sp, -8
    sw $ra, 0($sp)
    jal dictionary_find
    lw $ra, 0($sp)
    addiu $sp, $sp, 8
    beq $v0, $zero, fail_no_key
    sw $zero, 4($v0)
    lw $t0, 4($a0)
    addiu $t0, $t0, -1
    sw $t0, 4($a0)
    jr $ra

# dictionary_set: gives a key a value.
#   $a0: the dictionary, $a1: the key, $a2: the value
.globl dictionary_set
.text
dictionary_set:
    addiu $sp, $sp, -8
    sw $ra, 0($sp)
dictionary_set_find:
    jal dictionary_find
    beq $v0, $zero, dictionary_set_new
    sw $a2, 8($v0)
    j dictionary_set_done
dictionary_set_new:
    lw $t0, 8($a0)
    lw $t1, 12($a0)
    bne $t0, $t1, dictionary_set_add
    jal dictionary_grow
    j dictionary_set_find           # its place in the table is a different one now
dictionary_set_add:
    li $t2, 12
    mul $t2, $t0, $t2
    lw $t3, 16($a0)
    addu $t2, $t3, $t2
    sw $a3, 0($t2)
    sw $a1, 4($t2)
    sw $a2, 8($t2)
    addiu $t0, $t0, 1
    sw $t0, 8($a0)
    sw $t0, 0($v1)
    lw $t0, 4($a0)
    addiu $t0, $t0, 1
    sw $t0, 4($a0)
dictionary_set_done:
    lw $ra, 0($sp)
    addiu $sp, $sp, 8
    jr $ra

# dictionary_grow: makes room for twice as many entries.
#   $a0: the dictionary. $a0, $a1 and $a2 stay the same.
.globl dictionary_grow
.text
dictionary_grow:
    move $t7, $ra
    move $t6, $a0
    lw $t0, 12($t6)                 # how many entries there are
    sll $t1, $t0, 1
    sw $t1, 12($t6)
    li $t2, 12
    mul $a0, $t1, $t2
    jal allocate
    lw $t3, 16($t6)
    sw $v0, 16($t6)
    mul $t2, $t0, $t2
    addu $t2, $t3, $t2
dictionary_grow_copy:
    lw $t4, 0($t3)
    sw $t4, 0($v0)
    addiu $t3, $t3, 4
    addiu $v0, $v0, 4
    bne $t3, $t2, dictionary_grow_copy

    sll $a0, $t1, 3
    jal allocate                    # new memory is always filled with 0
    sw $v0, 20($t6)
    sll $t1, $t1, 1
    addiu $t1, $t1, -1              # the last place in the table
    lw $t2, 16($t6)
    move $t3, $zero
dictionary_grow_entry:
    lw $t4, 0($t2)
    addiu $t2, $t2, 12
    addiu $t3, $t3, 1
dictionary_grow_place:
    and $t4, $t4, $t1
    sll $t5, $t4, 2
    addu $t5, $v0, $t5
    addiu $t4, $t4, 1
    lw $t8, 0($t5)
    bne $t8, $zero, dictionary_grow_place
    sw $t3, 0($t5)
    bne $t3, $t0, dictionary_grow_entry
    move $a0, $t6
    jr $t7

# dictionary_next: the next entry that was not removed.
#   $a0: the dictionary, $a1: where to start   gives $v0: its position, or -1
.globl dictionary_next
.text
dictionary_next:
    lw $t0, 8($a0)
    slt $t1, $a1, $t0
    beq $t1, $zero, dictionary_next_none
    li $t1, 12
    mul $t1, $a1, $t1
    lw $t2, 16($a0)
    addu $t1, $t2, $t1
    lw $t1, 4($t1)
    move $v0, $a1
    addiu $a1, $a1, 1
    beq $t1, $zero, dictionary_next
    jr $ra
dictionary_next_none:
    li $v0, -1
    jr $ra

# dictionary_key, dictionary_value: from the entry at a position.
#   $a0: the dictionary, $a1: the position     gives $v0
.globl dictionary_key
.text
dictionary_key:
    li $t1, 12
    mul $t1, $a1, $t1
    lw $t2, 16($a0)
    addu $t1, $t2, $t1
    lw $v0, 4($t1)
    jr $ra

.globl dictionary_value
.text
dictionary_value:
    li $t1, 12
    mul $t1, $a1, $t1
    lw $t2, 16($a0)
    addu $t1, $t2, $t1
    lw $v0, 8($t1)
    jr $ra
