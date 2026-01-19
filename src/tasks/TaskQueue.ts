import { EventEmitter } from 'events';
import { Task, TaskRequirements, TaskResult } from './Task';

export interface QueueOptions {
  maxConcurrentTasks?: number;
  enablePrioritization?: boolean;
  enableRetry?: boolean;
  retryDelay?: number;
}

export interface TaskQueueStats {
  totalTasks: number;
  pendingTasks: number;
  inProgressTasks: number;
  completedTasks: number;
  failedTasks: number;
  cancelledTasks: number;
  averageExecutionTime: number;
}

export class TaskQueue extends EventEmitter {
  private tasks: Map<string, Task> = new Map();
  private pendingQueue: Task[] = [];
  private inProgress: Set<string> = new Set();
  private completed: Set<string> = new Set();
  private failed: Set<string> = new Set();
  private cancelled: Set<string> = new Set();
  private options: Required<QueueOptions>;
  private isProcessing: boolean = false;

  constructor(options: QueueOptions = {}) {
    super();
    this.options = {
      maxConcurrentTasks: 5,
      enablePrioritization: true,
      enableRetry: true,
      retryDelay: 5000,
      ...options
    };
  }

  public addTask(task: Task): void {
    this.tasks.set(task.getId(), task);
    this.pendingQueue.push(task);
    this.emit('taskAdded', task);
    
    if (this.options.enablePrioritization) {
      this.sortPendingQueue();
    }

    if (!this.isProcessing) {
      this.processQueue();
    }
  }

  public getTask(taskId: string): Task | undefined {
    return this.tasks.get(taskId);
  }

  public getAllTasks(): Task[] {
    return Array.from(this.tasks.values());
  }

  public getPendingTasks(): Task[] {
    return this.pendingQueue.filter(task => task.getStatus() === 'pending');
  }

  public getInProgressTasks(): Task[] {
    return Array.from(this.inProgress).map(id => this.tasks.get(id)!).filter(Boolean);
  }

  public getCompletedTasks(): Task[] {
    return Array.from(this.completed).map(id => this.tasks.get(id)!).filter(Boolean);
  }

  public getFailedTasks(): Task[] {
    return Array.from(this.failed).map(id => this.tasks.get(id)!).filter(Boolean);
  }

  public cancelTask(taskId: string): boolean {
    const task = this.tasks.get(taskId);
    if (!task) {
      return false;
    }

    if (task.getStatus() === 'pending') {
      task.cancel();
      this.pendingQueue = this.pendingQueue.filter(t => t.getId() !== taskId);
      this.cancelled.add(taskId);
      this.emit('taskCancelled', task);
      return true;
    } else if (task.getStatus() === 'in_progress') {
      task.cancel();
      this.inProgress.delete(taskId);
      this.cancelled.add(taskId);
      this.emit('taskCancelled', task);
      return true;
    }

    return false;
  }

  public retryTask(taskId: string): boolean {
    const task = this.tasks.get(taskId);
    if (!task || !task.canRetry()) {
      return false;
    }

    task.incrementRetry();
    task.status = 'pending';
    this.pendingQueue.push(task);
    this.failed.delete(taskId);
    
    if (this.options.enablePrioritization) {
      this.sortPendingQueue();
    }

    this.emit('taskRetried', task);
    return true;
  }

  public clear(): void {
    this.tasks.clear();
    this.pendingQueue = [];
    this.inProgress.clear();
    this.completed.clear();
    this.failed.clear();
    this.cancelled.clear();
    this.emit('queueCleared');
  }

  public getStats(): TaskQueueStats {
    const allTasks = Array.from(this.tasks.values());
    const completedTasks = allTasks.filter(t => t.getStatus() === 'completed');
    const executionTimes = completedTasks.map(t => t.getResult()?.executionTime || 0);
    const averageExecutionTime = executionTimes.length > 0 
      ? executionTimes.reduce((a, b) => a + b, 0) / executionTimes.length 
      : 0;

    return {
      totalTasks: this.tasks.size,
      pendingTasks: this.pendingQueue.length,
      inProgressTasks: this.inProgress.size,
      completedTasks: this.completed.size,
      failedTasks: this.failed.size,
      cancelledTasks: this.cancelled.size,
      averageExecutionTime
    };
  }

  private sortPendingQueue(): void {
    const priorityOrder = { 'critical': 0, 'high': 1, 'medium': 2, 'low': 3 };
    this.pendingQueue.sort((a, b) => {
      const priorityDiff = priorityOrder[a.getRequirements().priority] - priorityOrder[b.getRequirements().priority];
      if (priorityDiff !== 0) return priorityDiff;
      
      // If same priority, sort by creation time (older first)
      return a.getMetadata().createdAt.getTime() - b.getMetadata().createdAt.getTime();
    });
  }

  private async processQueue(): Promise<void> {
    if (this.isProcessing) {
      return;
    }

    this.isProcessing = true;

    try {
      while (this.pendingQueue.length > 0 && this.inProgress.size < this.options.maxConcurrentTasks) {
        const task = this.pendingQueue.shift()!;
        
        if (task.getStatus() === 'pending') {
          await this.executeTask(task);
        }
      }
    } finally {
      this.isProcessing = false;
      
      // If there are still pending tasks, continue processing
      if (this.pendingQueue.length > 0) {
        setTimeout(() => this.processQueue(), 100);
      }
    }
  }

  private async executeTask(task: Task): Promise<void> {
    const taskId = task.getId();
    
    try {
      task.start();
      this.inProgress.add(taskId);
      this.emit('taskStarted', task);

      // Simulate task execution
      const startTime = Date.now();
      const executionTime = task.getEstimatedExecutionTime();
      
      await this.delay(executionTime);
      
      const result: TaskResult = {
        success: true,
        data: { processed: true, taskId, executionTime },
        executionTime: Date.now() - startTime,
        timestamp: new Date()
      };

      task.complete(result);
      this.completed.add(taskId);
      this.emit('taskCompleted', task, result);

    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : 'Unknown error';
      
      if (this.options.enableRetry && task.canRetry()) {
        task.incrementRetry();
        this.failed.delete(taskId);
        this.pendingQueue.push(task);
        
        if (this.options.enablePrioritization) {
          this.sortPendingQueue();
        }

        // Schedule retry after delay
        setTimeout(() => {
          this.emit('taskRetryScheduled', task);
        }, this.options.retryDelay);

        this.emit('taskRetryScheduled', task);
      } else {
        task.fail(errorMessage);
        this.failed.add(taskId);
        this.emit('taskFailed', task, errorMessage);
      }
    } finally {
      this.inProgress.delete(taskId);
      
      // Continue processing the queue
      if (this.pendingQueue.length > 0 || this.inProgress.size > 0) {
        setTimeout(() => this.processQueue(), 100);
      }
    }
  }

  private delay(ms: number): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, ms));
  }

  public pause(): void {
    this.isProcessing = false;
    this.emit('queuePaused');
  }

  public resume(): void {
    if (!this.isProcessing) {
      this.processQueue();
    }
    this.emit('queueResumed');
  }

  public isPaused(): boolean {
    return !this.isProcessing;
  }
}