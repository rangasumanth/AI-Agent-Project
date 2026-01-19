import { v4 as uuidv4 } from 'uuid';

export interface TaskRequirements {
  capabilities: string[];
  priority: 'low' | 'medium' | 'high' | 'critical';
  timeout?: number;
  retryCount?: number;
}

export interface TaskResult {
  success: boolean;
  data?: any;
  error?: string;
  executionTime: number;
  timestamp: Date;
}

export interface TaskMetadata {
  createdAt: Date;
  updatedAt: Date;
  assignedTo?: string;
  retries: number;
  dependencies?: string[];
  tags?: string[];
}

export class Task {
  public id: string;
  public description: string;
  public data: any;
  public requirements: TaskRequirements;
  public status: 'pending' | 'assigned' | 'in_progress' | 'completed' | 'failed' | 'cancelled';
  public result?: TaskResult;
  public metadata: TaskMetadata;

  constructor(
    description: string,
    data: any,
    requirements: TaskRequirements
  ) {
    this.id = uuidv4();
    this.description = description;
    this.data = data;
    this.requirements = requirements;
    this.status = 'pending';
    this.metadata = {
      createdAt: new Date(),
      updatedAt: new Date(),
      retries: 0,
      dependencies: [],
      tags: []
    };
  }

  public getId(): string {
    return this.id;
  }

  public getDescription(): string {
    return this.description;
  }

  public getData(): any {
    return this.data;
  }

  public getRequirements(): TaskRequirements {
    return this.requirements;
  }

  public getStatus(): string {
    return this.status;
  }

  public getResult(): TaskResult | undefined {
    return this.result;
  }

  public getMetadata(): TaskMetadata {
    return this.metadata;
  }

  public assignTo(agentId: string): void {
    this.metadata.assignedTo = agentId;
    this.status = 'assigned';
    this.metadata.updatedAt = new Date();
  }

  public start(): void {
    this.status = 'in_progress';
    this.metadata.updatedAt = new Date();
  }

  public complete(result: TaskResult): void {
    this.status = 'completed';
    this.result = result;
    this.metadata.updatedAt = new Date();
  }

  public fail(error: string): void {
    this.status = 'failed';
    this.result = {
      success: false,
      error,
      executionTime: 0,
      timestamp: new Date()
    };
    this.metadata.updatedAt = new Date();
  }

  public cancel(): void {
    this.status = 'cancelled';
    this.metadata.updatedAt = new Date();
  }

  public canRetry(): boolean {
    const maxRetries = this.requirements.retryCount || 3;
    return this.metadata.retries < maxRetries;
  }

  public incrementRetry(): void {
    this.metadata.retries++;
    this.metadata.updatedAt = new Date();
  }

  public addDependency(taskId: string): void {
    if (!this.metadata.dependencies?.includes(taskId)) {
      this.metadata.dependencies = this.metadata.dependencies || [];
      this.metadata.dependencies.push(taskId);
      this.metadata.updatedAt = new Date();
    }
  }

  public removeDependency(taskId: string): void {
    if (this.metadata.dependencies) {
      this.metadata.dependencies = this.metadata.dependencies.filter(id => id !== taskId);
      this.metadata.updatedAt = new Date();
    }
  }

  public addTag(tag: string): void {
    if (!this.metadata.tags?.includes(tag)) {
      this.metadata.tags = this.metadata.tags || [];
      this.metadata.tags.push(tag);
      this.metadata.updatedAt = new Date();
    }
  }

  public removeTag(tag: string): void {
    if (this.metadata.tags) {
      this.metadata.tags = this.metadata.tags.filter(t => t !== tag);
      this.metadata.updatedAt = new Date();
    }
  }

  public hasTag(tag: string): boolean {
    return this.metadata.tags?.includes(tag) || false;
  }

  public isReady(): boolean {
    return this.status === 'pending';
  }

  public isCompleted(): boolean {
    return this.status === 'completed' || this.status === 'failed';
  }

  public getEstimatedExecutionTime(): number {
    // Simple estimation based on task description and data size
    const baseTime = 1000; // 1 second base
    const dataComplexity = this.data?.length || 1;
    const priorityMultiplier = {
      'low': 0.5,
      'medium': 1,
      'high': 1.5,
      'critical': 2
    }[this.requirements.priority];

    return baseTime * dataComplexity * priorityMultiplier;
  }

  public toJSON(): any {
    return {
      id: this.id,
      description: this.description,
      data: this.data,
      requirements: this.requirements,
      status: this.status,
      result: this.result,
      metadata: this.metadata
    };
  }

  public static fromJSON(json: any): Task {
    const task = new Task(json.description, json.data, json.requirements);
    task.id = json.id;
    task.status = json.status;
    task.result = json.result;
    task.metadata = json.metadata;
    return task;
  }
}