# Memory for objects. It is handed out from start to end and never reused.

# Where the next object goes, and the end of the memory asked for so far.
.globl heap_next
.data
.align 2
heap_next: .word 0

.globl heap_end
.data
.align 2
heap_end: .word 0

# allocate: finds room for an object.
#   $a0: how many bytes      gives $v0: the address, a multiple of 8
# Only changes $v0, $a0, $t8 and $t9, so that other routines can rely on the rest.
.globl allocate
.text
allocate:
    addiu $a0, $a0, 7
    srl $a0, $a0, 3
    sll $a0, $a0, 3
    lw $v0, heap_next
    lw $t8, heap_end
    addu $t9, $v0, $a0
    sltu $t8, $t8, $t9
    bne $t8, $zero, allocate_more
    sw $t9, heap_next
    jr $ra
allocate_more:
    # Ask the system for at least 64 KB. It always follows what we have already.
    move $t8, $a0
    li $t9, 65536
    sltu $v0, $a0, $t9
    beq $v0, $zero, allocate_ask
    move $a0, $t9
allocate_ask:
    move $t9, $a0
    li $v0, 9
    syscall
    addu $t9, $v0, $t9
    lw $a0, heap_end
    sw $t9, heap_end
    bne $a0, $zero, allocate_retry
    sw $v0, heap_next
allocate_retry:
    move $a0, $t8
    j allocate

# new_cells: makes room for the variables that the lines of `together` share.
#   $a0: how many            gives $v0: the cells, 8 bytes each, after 8 unused bytes
.globl new_cells
.text
new_cells:
    sll $a0, $a0, 3
    addiu $a0, $a0, 8
    j allocate

# new_object: makes an object of a class. Its fields still have to be filled in.
#   $a0: the class, $a1: how many fields      gives $v0: the object
.globl new_object
.text
new_object:
    move $t0, $a0
    move $t1, $ra
    sll $a0, $a1, 2
    addiu $a0, $a0, 4
    jal allocate
    sw $t0, 0($v0)
    jr $t1

# is_class: whether an object belongs to a class, or to one that builds on it.
#   $a0: any value, $a1: the class            gives $v0: 1 or 0
.globl is_class
.text
is_class:
    lw $v0, 0($a0)
is_class_next:
    sltiu $t0, $v0, 16              # small numbers are the built-in kinds
    bne $t0, $zero, is_class_no
    beq $v0, $a1, is_class_yes
    lw $v0, 4($v0)                  # the parent
    j is_class_next
is_class_yes:
    li $v0, 1
    jr $ra
is_class_no:
    li $v0, 0
    jr $ra

# get_item, set_item, has_item, items_of: for values that can be of several
# kinds. They look at the kind and continue with the routine that fits.
.globl get_item
.text
get_item:
    lw $t0, 0($a0)
    li $t1, 6
    beq $t0, $t1, dictionary_get
    lw $a1, 4($a1)
    li $t1, 5
    beq $t0, $t1, list_get
    j text_get

.globl set_item
.text
set_item:
    lw $t0, 0($a0)
    li $t1, 6
    beq $t0, $t1, dictionary_set
    lw $a1, 4($a1)
    j list_set

.globl has_item
.text
has_item:
    lw $t0, 0($a0)
    li $t1, 6
    beq $t0, $t1, dictionary_has
    li $t1, 5
    beq $t0, $t1, list_has
    j text_has

# items_of: a list of the items of a list, the keys of a dictionary, or the
# letters of a text.
.globl items_of
.text
items_of:
    lw $t0, 0($a0)
    li $t1, 5
    bne $t0, $t1, items_of_other
    move $v0, $a0
    jr $ra
items_of_other:
    addiu $sp, $sp, -24
    sw $ra, 16($sp)
    sw $s0, 0($sp)
    sw $s1, 4($sp)
    sw $s2, 8($sp)
    move $s0, $a0
    move $s1, $zero                 # the position
    li $a0, 4
    jal new_list
    move $s2, $v0
    lw $t0, 0($s0)
    li $t1, 6
    beq $t0, $t1, items_of_keys
items_of_letters:
    lw $t0, 8($s0)
    beq $s1, $t0, items_of_done
    move $a0, $s0
    move $a1, $s1
    jal text_letter
    lw $t0, 8($v0)
    addu $s1, $s1, $t0
    move $a0, $s2
    move $a1, $v0
    jal list_add
    j items_of_letters
items_of_keys:
    move $a0, $s0
    move $a1, $s1
    jal dictionary_next
    bltz $v0, items_of_done
    addiu $s1, $v0, 1
    move $a0, $s0
    move $a1, $v0
    jal dictionary_key
    move $a0, $s2
    move $a1, $v0
    jal list_add
    j items_of_keys
items_of_done:
    move $v0, $s2
    lw $ra, 16($sp)
    lw $s0, 0($sp)
    lw $s1, 4($sp)
    lw $s2, 8($sp)
    addiu $sp, $sp, 24
    jr $ra
