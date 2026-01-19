import { BaseAgent, AgentCapabilities } from './BaseAgent';
import { Logger } from '../utils/Logger';

export interface Task {
  id: string;
  description: string;
  data: any;
  priority: 'low' | 'medium' | 'high' | 'critical';
  createdAt: Date;
  assignedTo?: string;
  status: 'pending' | 'assigned' | 'in_progress' | 'completed' | 'failed';
  result?: any;
  error?: string;
}

export class TaskProcessingAgent extends BaseAgent {
  private currentTask: Task | null = null;
  private logger: Logger;

  constructor(name: string, capabilities: AgentCapabilities = {}) {
    super(name, 'task-processor', {
      'data-processing': true,
      'analysis': true,
      'computation': true,
      ...capabilities
    });
    this.logger = new Logger(`TaskAgent-${name}`);
  }

  public async processTask(task: Task): Promise<any> {
    this.currentTask = task;
    this.updateStatus('busy');

    try {
      this.logger.info(`Starting task processing: ${task.id} - ${task.description}`);
      
      // Simulate task processing based on task type
      const result = await this.executeTask(task);
      
      this.currentTask.status = 'completed';
      this.currentTask.result = result;
      this.updateStatus('idle');
      
      this.logger.info(`Task completed successfully: ${task.id}`);
      return result;
    } catch (error) {
      this.currentTask.status = 'failed';
      this.currentTask.error = error instanceof Error ? error.message : 'Unknown error';
      this.updateStatus('error');
      
      this.logger.error(`Task failed: ${task.id}`, error);
      throw error;
    } finally {
      this.currentTask = null;
    }
  }

  protected getCurrentTask(): string | undefined {
    return this.currentTask?.id;
  }

  private async executeTask(task: Task): Promise<any> {
    // Simulate different types of task processing
    switch (task.description.toLowerCase()) {
      case 'data analysis':
        return this.performDataAnalysis(task.data);
      case 'computation':
        return this.performComputation(task.data);
      case 'file processing':
        return this.processFile(task.data);
      default:
        return this.performGenericTask(task);
    }
  }

  private async performDataAnalysis(data: any): Promise<any> {
    // Simulate data analysis
    await this.delay(1000 + Math.random() * 2000);
    
    return {
      summary: {
        totalRecords: data?.length || 0,
        average: data?.reduce((a: number, b: number) => a + b, 0) / (data?.length || 1),
        min: Math.min(...data) || 0,
        max: Math.max(...data) || 0
      },
      processedAt: new Date().toISOString()
    };
  }

  private async performComputation(data: any): Promise<any> {
    // Simulate computation
    await this.delay(500 + Math.random() * 1500);
    
    if (data?.formula === 'fibonacci') {
      return this.fibonacci(data?.n || 10);
    }
    
    return {
      result: data?.x * data?.y || 0,
      computedAt: new Date().toISOString()
    };
  }

  private async processFile(data: any): Promise<any> {
    // Simulate file processing
    await this.delay(2000 + Math.random() * 3000);
    
    return {
      fileName: data?.fileName || 'unknown',
      size: data?.size || 0,
      processedAt: new Date().toISOString(),
      status: 'processed'
    };
  }

  private async performGenericTask(task: Task): Promise<any> {
    // Simulate generic task processing
    await this.delay(500 + Math.random() * 1000);
    
    return {
      taskId: task.id,
      processed: true,
      timestamp: new Date().toISOString(),
      message: `Task "${task.description}" processed successfully`
    };
  }

  private fibonacci(n: number): number {
    if (n <= 1) return n;
    return this.fibonacci(n - 1) + this.fibonacci(n - 2);
  }

  private delay(ms: number): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, ms));
  }

  public getCurrentTaskInfo(): Task | null {
    return this.currentTask;
  }
}