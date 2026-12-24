# A list is [5, how many items, how many fit, where the items are]. The items
# are addresses of objects, which is why they can be of different kinds. When a
# list is full, its items move to a place twice as large.

# new_list: an empty list.   $a0: how many items it should have room for
.globl new_list
.text
new_list:
    move $t0, $a0
    li $t1, 4
    slt $t2, $t0, $t1
    beq $t2, $zero, new_list_make
    move $t0, $t1
new_list_make:
    move $t1, $ra
    li $a0, 16
    jal allocate
    move $t2, $v0
    sll $a0, $t0, 2
    jal allocate
    li $t3, 5
    sw $t3, 0($t2)
    sw $t0, 8($t2)
    sw $v0, 12($t2)
    move $v0, $t2
    jr $t1

# list_add: adds an item at the end.   $a0: the list, $a1: the item
.globl list_add
.text
list_add:
    lw $t0, 4($a0)
    lw $t1, 8($a0)
    beq $t0, $t1, list_add_grow
list_add_store:
    lw $t1, 12($a0)
    sll $t2, $t0, 2
    addu $t1, $t1, $t2
    sw $a1, 0($t1)
    addiu $t0, $t0, 1
    sw $t0, 4($a0)
    jr $ra
list_add_grow:
    move $t3, $ra
    move $t4, $a0
    sll $t1, $t1, 1
    sw $t1, 8($a0)
    sll $a0, $t1, 2
    jal allocate
    move $a0, $t4
    lw $t1, 12($a0)
    sw $v0, 12($a0)
    sll $t2, $t0, 2
    addu $t2, $t1, $t2
list_add_copy:
    lw $t4, 0($t1)
    sw $t4, 0($v0)
    addiu $t1, $t1, 4
    addiu $v0, $v0, 4
    bne $t1, $t2, list_add_copy
    move $ra, $t3
    j list_add_store

# list_get: the item at a position. Negative positions count from the end.
#   $a0: the list, $a1: the position           gives $v0
.globl list_get
.text
list_get:
    lw $t0, 4($a0)
    bgez $a1, list_get_check
    addu $a1, $a1, $t0
list_get_check:
    sltu $t1, $a1, $t0              # a position that is still negative counts as very large
    beq $t1, $zero, fail_no_item
    lw $t0, 12($a0)
    sll $t1, $a1, 2
    addu $t0, $t0, $t1
    lw $v0, 0($t0)
    jr $ra

# list_set: replaces an item.   $a0: the list, $a1: the position, $a2: the item
.globl list_set
.text
list_set:
    lw $t0, 4($a0)
    bgez $a1, list_set_check
    addu $a1, $a1, $t0
list_set_check:
    sltu $t1, $a1, $t0
    beq $t1, $zero, fail_no_item
    lw $t0, 12($a0)
    sll $t1, $a1, 2
    addu $t0, $t0, $t1
    sw $a2, 0($t0)
    jr $ra

# list_has: whether a list contains something equal.
#   $a0: the list, $a1: the value              gives $v0: 1 or 0
.globl list_has
.text
list_has:
    la $t9, list_has_inner
    j with_site

.globl list_has_inner
.text
list_has_inner:
    addiu $sp, $sp, -8
    sw $ra, 0($sp)
    jal list_find
    nor $v0, $v0, $zero             # not found is -1
    sltu $v0, $zero, $v0
    lw $ra, 0($sp)
    addiu $sp, $sp, 8
    jr $ra

# list_find: the position of the first equal item, or -1.
#   $a0: the list, $a1: the value              gives $v0
.globl list_find
.text
list_find:
    addiu $sp, $sp, -16
    sw $ra, 0($sp)
    sw $s0, 4($sp)
    sw $s1, 8($sp)
    sw $s2, 12($sp)
    move $s0, $a0
    move $s1, $a1
    move $s2, $zero
list_find_next:
    lw $t0, 4($s0)
    beq $s2, $t0, list_find_nothing
    lw $t0, 12($s0)
    sll $t1, $s2, 2
    addu $t0, $t0, $t1
    lw $a0, 0($t0)
    move $a1, $s1
    jal equal_inner
    bne $v0, $zero, list_find_done
    addiu $s2, $s2, 1
    j list_find_next
list_find_nothing:
    li $s2, -1
list_find_done:
    move $v0, $s2
    lw $ra, 0($sp)
    lw $s0, 4($sp)
    lw $s1, 8($sp)
    lw $s2, 12($sp)
    addiu $sp, $sp, 16
    jr $ra

# list_remove: removes the first equal item.   $a0: the list, $a1: the value
.globl list_remove
.text
list_remove:
    la $t9, list_remove_inner
    j with_site

.globl list_remove_inner
.text
list_remove_inner:
    addiu $sp, $sp, -8
    sw $ra, 0($sp)
    sw $a0, 4($sp)
    jal list_find
    lw $ra, 0($sp)
    lw $a0, 4($sp)
    addiu $sp, $sp, 8
    bltz $v0, list_remove_nothing
    lw $t0, 4($a0)
    addiu $t0, $t0, -1
    sw $t0, 4($a0)
    lw $t1, 12($a0)
    sll $t2, $v0, 2
    addu $t2, $t1, $t2              # the item to remove
    sll $t0, $t0, 2
    addu $t0, $t1, $t0              # the last item
list_remove_move:
    beq $t2, $t0, list_remove_done
    lw $t3, 4($t2)
    sw $t3, 0($t2)
    addiu $t2, $t2, 4
    j list_remove_move
list_remove_done:
    jr $ra
list_remove_nothing:
    lw $ra, site
    la $v1, message_notInList
    j fail

# join_lists: a + b, as a new list.   $a0, $a1: the lists     gives $v0
.globl join_lists
.text
join_lists:
    move $t5, $ra
    move $t6, $a0
    lw $a0, 4($t6)
    lw $t0, 4($a1)
    addu $a0, $a0, $t0
    jal new_list
    lw $t0, 4($t6)
    lw $t1, 4($a1)
    addu $t0, $t0, $t1
    sw $t0, 4($v0)
    lw $t4, 12($v0)                 # where the next item goes
    move $t7, $zero                 # how many lists are done
join_lists_list:
    lw $t0, 12($t6)
    lw $t1, 4($t6)
    sll $t1, $t1, 2
    addu $t1, $t0, $t1
join_lists_item:
    beq $t0, $t1, join_lists_end
    lw $t2, 0($t0)
    sw $t2, 0($t4)
    addiu $t0, $t0, 4
    addiu $t4, $t4, 4
    j join_lists_item
join_lists_end:
    move $t6, $a1
    addiu $t7, $t7, 1
    li $t0, 1
    beq $t7, $t0, join_lists_list
    jr $t5

# list_sum: adds up a list of numbers.   $a0: the list     gives $v0: an object
.globl list_sum
.text
list_sum:
    lw $t0, 12($a0)
    lw $t1, 4($a0)
    sll $t1, $t1, 2
    addu $t1, $t0, $t1
    move $t2, $zero                 # the sum, as long as all are a Whole
    li $t3, 1
list_sum_whole:
    beq $t0, $t1, list_sum_whole_done
    lw $t4, 0($t0)
    lw $t5, 0($t4)
    bne $t5, $t3, list_sum_decimals
    lw $t5, 4($t4)
    add $t2, $t2, $t5               # stops the program if it is too large
    addiu $t0, $t0, 4
    j list_sum_whole
list_sum_whole_done:
    move $a0, $t2
    j label_whole
list_sum_decimals:
    mtc1 $t2, $f12
    cvt.d.w $f12, $f12
list_sum_decimal:
    lw $t4, 0($t0)
    lw $t5, 0($t4)
    bne $t5, $t3, list_sum_add
    lw $t5, 4($t4)
    mtc1 $t5, $f0
    cvt.d.w $f0, $f0
    j list_sum_added
list_sum_add:
    ldc1 $f0, 8($t4)
list_sum_added:
    add.d $f12, $f12, $f0
    addiu $t0, $t0, 4
    bne $t0, $t1, list_sum_decimal
    j label_decimal

# equal: whether two values of any kind are equal.
#   $a0, $a1: the objects    gives $v0: 1 or 0
.globl equal
.text
equal:
    la $t9, equal_inner
    j with_site

.globl equal_inner
.text
equal_inner:
    beq $a0, $a1, equal_yes
    lw $t0, 0($a0)
    lw $t1, 0($a1)
    addiu $t2, $t0, -1              # 1 and 2 are the numbers
    addiu $t3, $t1, -1
    or $t2, $t2, $t3
    sltiu $t2, $t2, 2
    bne $t2, $zero, equal_numbers
    bne $t0, $t1, equal_no
    li $t2, 3
    beq $t0, $t2, text_equal
    li $t2, 4
    beq $t0, $t2, equal_bools
    j equal_contents
equal_numbers:
    move $t7, $ra
    jal both_to_decimals
    move $ra, $t7
    c.eq.d $f12, $f14
    bc1t equal_yes
    j equal_no
equal_bools:
    lw $t0, 4($a0)
    lw $t1, 4($a1)
    bne $t0, $t1, equal_no
equal_yes:
    li $v0, 1
    jr $ra
equal_no:
    move $v0, $zero
    jr $ra

# equal_contents: compares two lists, dictionaries or objects of the same class.
.globl equal_contents
.text
equal_contents:
    addiu $sp, $sp, -24
    sltu $t2, $sp, $gp
    bne $t2, $zero, fail_deep
    sw $ra, 0($sp)
    sw $s0, 4($sp)
    sw $s1, 8($sp)
    sw $s2, 12($sp)
    move $s0, $a0
    move $s1, $a1
    li $t2, 6
    beq $t0, $t2, equal_contents_dictionary
    # Walk over the items or the fields. $s2 is how many are left.
    li $t2, 5
    beq $t0, $t2, equal_contents_list
    lw $s2, 8($t0)
    addiu $s0, $s0, 4
    addiu $s1, $s1, 4
    j equal_contents_next
equal_contents_list:
    lw $s2, 4($s0)
    lw $t0, 4($s1)
    bne $s2, $t0, equal_contents_no
    lw $s0, 12($s0)
    lw $s1, 12($s1)
equal_contents_next:
    beq $s2, $zero, equal_contents_yes
    lw $a0, 0($s0)
    lw $a1, 0($s1)
    jal equal_inner
    beq $v0, $zero, equal_contents_done
    addiu $s0, $s0, 4
    addiu $s1, $s1, 4
    addiu $s2, $s2, -1
    j equal_contents_next
equal_contents_dictionary:
    lw $t0, 4($s0)
    lw $t1, 4($s1)
    bne $t0, $t1, equal_contents_no
    move $s2, $zero                 # the position
equal_contents_entry:
    move $a0, $s0
    move $a1, $s2
    jal dictionary_next
    bltz $v0, equal_contents_yes
    move $s2, $v0
    move $a0, $s0
    move $a1, $s2
    jal dictionary_key
    move $a0, $s1
    move $a1, $v0
    jal dictionary_find
    beq $v0, $zero, equal_contents_done
    lw $a1, 8($v0)
    sw $a1, 16($sp)
    move $a0, $s0
    move $a1, $s2
    jal dictionary_value
    move $a0, $v0
    lw $a1, 16($sp)
    jal equal_inner
    beq $v0, $zero, equal_contents_done
    addiu $s2, $s2, 1
    j equal_contents_entry
equal_contents_yes:
    li $v0, 1
    j equal_contents_done
equal_contents_no:
    move $v0, $zero
equal_contents_done:
    lw $ra, 0($sp)
    lw $s0, 4($sp)
    lw $s1, 8($sp)
    lw $s2, 12($sp)
    addiu $sp, $sp, 24
    jr $ra
