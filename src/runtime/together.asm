# Running several lines at the same time.
#
# MIPS does one thing after another, so the lines take turns. Each has a stack of
# its own, and runs until it has to wait. Then another one continues. Switching
# means saving the registers on one stack and loading them from another.
#
# A strand is [next, stack pointer, when to wake up, parent, how many lines it
# waits for, 0], followed by its stack.

# The strand that is running. The first one is the main program.
.globl strand_now
.data
.align 2
strand_now: .word strand_main
strand_main: .word 0, 0, 0, 0, 0, 0

# Strands that can continue, those that are waiting (the first to wake up comes
# first), and those that are done, whose memory can be used again.
.globl strands_ready
.data
.align 2
strands_ready: .word 0

.globl strands_waiting
.data
.align 2
strands_waiting: .word 0

.globl strands_done
.data
.align 2
strands_done: .word 0

# start_strand: prepares one line of `together`. It starts at the next switch.
#   $a0: its function, $a1: the cells with the variables
.globl start_strand
.text
start_strand:
    addiu $sp, $sp, -16
    sw $ra, 0($sp)
    sw $a0, 4($sp)
    sw $a1, 8($sp)
    lw $v0, strands_done
    beq $v0, $zero, start_strand_new
    lw $t0, 0($v0)
    sw $t0, strands_done
    j start_strand_fill
start_strand_new:
    li $a0, 65536
    jal allocate
start_strand_fill:
    lw $t0, strand_now
    sw $t0, 12($v0)
    lw $t1, 16($t0)
    addiu $t1, $t1, 1
    sw $t1, 16($t0)
    sw $zero, 16($v0)
    # Fill its stack as if it had been stopped just before strand_begin.
    li $t0, 65440                   # 65536 - the 96 bytes that switching saves
    addu $t0, $v0, $t0
    sw $t0, 4($v0)
    la $t1, strand_begin
    sw $t1, 0($t0)
    lw $t1, 4($sp)
    sw $t1, 4($t0)                  # $s0: the function
    lw $t1, 8($sp)
    sw $t1, 8($t0)                  # $s1: the cells
    addiu $t1, $v0, 4096            # as deep as the stack may go
    sw $t1, 36($t0)
    sw $zero, 40($t0)
    move $a0, $v0
    lw $ra, 0($sp)
    addiu $sp, $sp, 16
    j strand_is_ready

# strand_is_ready: puts strand $a0 behind the others that can continue.
.globl strand_is_ready
.text
strand_is_ready:
    sw $zero, 0($a0)
    la $t0, strands_ready
strand_is_ready_next:
    lw $t1, 0($t0)
    beq $t1, $zero, strand_is_ready_last
    move $t0, $t1
    j strand_is_ready_next
strand_is_ready_last:
    sw $a0, 0($t0)
    jr $ra

.globl strand_begin
.text
strand_begin:
    move $a0, $s1
    jalr $s0
    # The line is done. Its parent continues when all of its lines are.
    lw $t2, strand_now
    lw $t0, strands_done
    sw $t0, 0($t2)
    sw $t2, strands_done
    lw $a0, 12($t2)
    lw $t0, 16($a0)
    addiu $t0, $t0, -1
    sw $t0, 16($a0)
    bne $t0, $zero, strand_choose
    jal strand_is_ready
    j strand_choose

# finish_strands: waits until all lines that this strand started are done.
.globl finish_strands
.text
finish_strands:
    lw $t0, strand_now
    lw $t1, 16($t0)
    bne $t1, $zero, strand_switch
    jr $ra

# strand_switch: stops here and lets another strand continue.
.globl strand_switch
.text
strand_switch:
    addiu $sp, $sp, -96
    sw $ra, 0($sp)
    sw $s0, 4($sp)
    sw $s1, 8($sp)
    sw $s2, 12($sp)
    sw $s3, 16($sp)
    sw $s4, 20($sp)
    sw $s5, 24($sp)
    sw $s6, 28($sp)
    sw $s7, 32($sp)
    sw $gp, 36($sp)
    lw $t0, site
    sw $t0, 40($sp)
    sdc1 $f20, 48($sp)
    sdc1 $f22, 56($sp)
    sdc1 $f24, 64($sp)
    sdc1 $f26, 72($sp)
    sdc1 $f28, 80($sp)
    sdc1 $f30, 88($sp)
    lw $t0, strand_now
    sw $sp, 4($t0)
    j strand_choose

# strand_choose: continues with the next strand that can.
.globl strand_choose
.text
strand_choose:
    lw $t0, strands_ready
    beq $t0, $zero, strand_choose_wait
    lw $t1, 0($t0)
    sw $t1, strands_ready
    j strand_continue
strand_choose_wait:
    # All of them are waiting, so really wait for the first one.
    lw $t0, strands_waiting
    lw $t1, 0($t0)
    sw $t1, strands_waiting
    li $v0, 30
    syscall                         # the time in $a0
    lw $t1, 8($t0)
    subu $a0, $t1, $a0
    blez $a0, strand_continue
    li $v0, 32
    syscall
strand_continue:
    sw $t0, strand_now
    lw $sp, 4($t0)
    lw $ra, 0($sp)
    lw $s0, 4($sp)
    lw $s1, 8($sp)
    lw $s2, 12($sp)
    lw $s3, 16($sp)
    lw $s4, 20($sp)
    lw $s5, 24($sp)
    lw $s6, 28($sp)
    lw $s7, 32($sp)
    lw $gp, 36($sp)
    lw $t0, 40($sp)
    sw $t0, site
    ldc1 $f20, 48($sp)
    ldc1 $f22, 56($sp)
    ldc1 $f24, 64($sp)
    ldc1 $f26, 72($sp)
    ldc1 $f28, 80($sp)
    ldc1 $f30, 88($sp)
    addiu $sp, $sp, 96
    jr $ra

# pause: waits, and lets other strands continue meanwhile.
#   $f12: how many seconds
.globl pause
.text
pause:
    ldc1 $f2, thousand
    mul.d $f12, $f12, $f2
    addiu $sp, $sp, -8
    sw $ra, 0($sp)
    jal round_down
    lw $ra, 0($sp)
    addiu $sp, $sp, 8
    bgez $v0, pause_start
    move $v0, $zero
pause_start:
    move $t2, $v0
    li $t3, 0x3fffffff              # about 12 days, so that times stay comparable
    slt $t4, $t2, $t3
    bne $t4, $zero, pause_until
    move $t2, $t3
pause_until:
    li $v0, 30
    syscall
    addu $t2, $a0, $t2              # when to wake up
    lw $a0, strand_now
    sw $t2, 8($a0)
    la $t0, strands_waiting
pause_place:
    lw $t1, 0($t0)
    beq $t1, $zero, pause_insert
    lw $t3, 8($t1)
    subu $t3, $t2, $t3
    bltz $t3, pause_insert
    move $t0, $t1
    j pause_place
pause_insert:
    sw $t1, 0($a0)
    sw $a0, 0($t0)
    j strand_switch

.globl thousand
.data
.align 3
thousand: .word 0, 0x408f4000                   # 1000.0
