import { v4 as uuidv4 } from 'uuid';
import { Logger } from '../utils/Logger';

export interface AgentCapabilities {
  [key: string]: boolean;
}

export interface AgentStatus {
  id: string;
  name: string;
  type: string;
  status: 'idle' | 'busy' | 'error' | 'offline';
  capabilities: AgentCapabilities;
  lastActive: Date;
  currentTask?: string;
}

export abstract class BaseAgent {
  protected id: string;
  protected name: string;
  protected type: string;
  protected status: AgentStatus['status'];
  protected capabilities: AgentCapabilities;
  protected logger: Logger;
  protected lastActive: Date;

  constructor(name: string, type: string, capabilities: AgentCapabilities) {
    this.id = uuidv4();
    this.name = name;
    this.type = type;
    this.status = 'idle';
    this.capabilities = capabilities;
    this.logger = new Logger(`Agent-${name}`);
    this.lastActive = new Date();
  }

  public getId(): string {
    return this.id;
  }

  public getName(): string {
    return this.name;
  }

  public getType(): string {
    return this.type;
  }

  public getStatus(): AgentStatus {
    return {
      id: this.id,
      name: this.name,
      type: this.type,
      status: this.status,
      capabilities: this.capabilities,
      lastActive: this.lastActive,
      currentTask: this.getCurrentTask()
    };
  }

  public getCapabilities(): AgentCapabilities {
    return this.capabilities;
  }

  public abstract processTask(task: any): Promise<any>;
  
  protected abstract getCurrentTask(): string | undefined;

  public updateStatus(status: AgentStatus['status']): void {
    this.status = status;
    this.lastActive = new Date();
    this.logger.info(`Status updated to: ${status}`);
  }

  public hasCapability(capability: string): boolean {
    return this.capabilities[capability] || false;
  }

  public getCapabilitiesList(): string[] {
    return Object.keys(this.capabilities).filter(cap => this.capabilities[cap]);
  }

  public toJSON(): AgentStatus {
    return this.getStatus();
  }
}