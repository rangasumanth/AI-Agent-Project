import { EventEmitter } from 'events';
import { AgentManager } from '../agents/AgentManager';
import { TaskQueue, TaskQueueStats } from './TaskQueue';
import { Task, TaskRequirements, TaskResult } from './Task';
import { CommunicationChannel } from '../communication/CommunicationChannel';
import { MessageFactory } from '../communication/Message';

export interface TaskAssignment {
  taskId: string;
  agentId: string;
  assignedAt: Date;
}

export interface CoordinatorOptions {
  enableAutoAssignment?: boolean;
  enableLoadBalancing?: boolean;
  enableTaskDependencies?: boolean;
  heartbeatInterval?: number;
}

export class TaskCoordinator extends EventEmitter {
  private agentManager: AgentManager;
  private taskQueue: TaskQueue;
  private assignments: Map<string, TaskAssignment> = new Map();
  private options: Required<CoordinatorOptions>;
  private heartbeatInterval?: NodeJS.Timeout;
  private communicationChannel: CommunicationChannel;

  constructor(
    agentManager: AgentManager,
    taskQueue: TaskQueue,
    communicationChannel: CommunicationChannel,
    options: CoordinatorOptions = {}
  ) {
    super();
    this.agentManager = agentManager;
    this.taskQueue = taskQueue;
    this.communicationChannel = communicationChannel;
    this.options = {
      enableAutoAssignment: true,
      enableLoadBalancing: true,
      enableTaskDependencies: true,
      heartbeatInterval: 30000,
      ...options
    };

    this.setupEventHandlers();
  }

  private setupEventHandlers(): void {
    // Listen for task queue events
    this.taskQueue.on('taskAdded', (task) => {
      this.emit('taskAdded', task);
      if (this.options.enableAutoAssignment) {
        this.assignTask(task);
      }
    });

    this.taskQueue.on('taskStarted', (task) => {
      this.emit('taskStarted', task);
    });

    this.taskQueue.on('taskCompleted', (task, result) => {
      this.emit('taskCompleted', task, result);
      this.cleanupAssignment(task.getId());
    });

    this.taskQueue.on('taskFailed', (task, error) => {
      this.emit('taskFailed', task, error);
      this.cleanupAssignment(task.getId());
    });

    // Listen for agent manager events
    this.agentManager.on('agentRegistered', (agent) => {
      this.emit('agentRegistered', agent);
      // Check if any pending tasks can be assigned to this new agent
      if (this.options.enableAutoAssignment) {
        this.assignPendingTasks();
      }
    });

    this.agentManager.on('agentUnregistered', (agent) => {
      this.emit('agentUnregistered', agent);
      // Reassign tasks from the unregistered agent
      this.reassignTasksFromAgent(agent.getId());
    });

    this.agentManager.on('agentStatusChanged', (agent, status) => {
      this.emit('agentStatusChanged', agent, status);
      // If agent became available, assign pending tasks
      if (status === 'idle' && this.options.enableAutoAssignment) {
        this.assignPendingTasks();
      }
    });
  }

  public createTask(
    description: string,
    data: any,
    requirements: TaskRequirements
  ): Task {
    const task = new Task(description, data, requirements);
    this.taskQueue.addTask(task);
    return task;
  }

  public assignTask(task: Task): boolean {
    if (task.getStatus() !== 'pending') {
      return false;
    }

    const agent = this.findBestAgentForTask(task);
    if (agent) {
      return this.assignTaskToAgent(task, agent);
    }

    return false;
  }

  public assignTaskToAgent(task: Task, agentId: string): boolean {
    const agent = this.agentManager.getAgent(agentId);
    if (!agent) {
      return false;
    }

    task.assignTo(agentId);
    this.assignments.set(task.getId(), {
      taskId: task.getId(),
      agentId,
      assignedAt: new Date()
    });

    // Send task to agent via communication channel
    const message = MessageFactory.createTaskMessage(
      'coordinator',
      agentId,
      {
        taskId: task.getId(),
        description: task.getDescription(),
        data: task.getData(),
        requirements: task.getRequirements()
      }
    );

    this.communicationChannel.sendMessage(message)
      .then(() => {
        this.emit('taskAssigned', task, agent);
      })
      .catch((error) => {
        this.emit('taskAssignmentFailed', task, agent, error);
        // Revert assignment if message sending failed
        task.status = 'pending';
        this.assignments.delete(task.getId());
      });

    return true;
  }

  public findBestAgentForTask(task: Task): string | null {
    const requirements = task.getRequirements();
    const capableAgents = this.agentManager.getAgentsByCapability(requirements.capabilities[0]);
    
    if (capableAgents.length === 0) {
      return null;
    }

    if (this.options.enableLoadBalancing) {
      return this.selectAgentWithLoadBalancing(capableAgents);
    }

    // Simple selection: return first available agent
    const availableAgents = capableAgents.filter(agent => agent.getStatus().status === 'idle');
    return availableAgents.length > 0 ? availableAgents[0].getId() : capableAgents[0].getId();
  }

  private selectAgentWithLoadBalancing(agents: any[]): string {
    // Select agent with least current load
    let bestAgent = agents[0];
    let minLoad = Infinity;

    for (const agent of agents) {
      const agentId = agent.getId();
      const currentLoad = this.getAgentCurrentLoad(agentId);
      
      if (currentLoad < minLoad) {
        minLoad = currentLoad;
        bestAgent = agent;
      }
    }

    return bestAgent.getId();
  }

  private getAgentCurrentLoad(agentId: string): number {
    const assignmentCount = Array.from(this.assignments.values())
      .filter(assignment => assignment.agentId === agentId)
      .length;
    
    return assignmentCount;
  }

  private assignPendingTasks(): void {
    const pendingTasks = this.taskQueue.getPendingTasks();
    for (const task of pendingTasks) {
      if (task.getStatus() === 'pending') {
        this.assignTask(task);
      }
    }
  }

  private reassignTasksFromAgent(agentId: string): void {
    const tasksToReassign = Array.from(this.assignments.entries())
      .filter(([_, assignment]) => assignment.agentId === agentId)
      .map(([taskId, _]) => taskId);

    for (const taskId of tasksToReassign) {
      const task = this.taskQueue.getTask(taskId);
      if (task && task.getStatus() === 'in_progress') {
        // Mark task as pending for reassignment
        task.status = 'pending';
        this.assignments.delete(taskId);
        this.taskQueue.addTask(task); // This will trigger reassignment
      }
    }
  }

  private cleanupAssignment(taskId: string): void {
    this.assignments.delete(taskId);
  }

  public getAssignment(taskId: string): TaskAssignment | undefined {
    return this.assignments.get(taskId);
  }

  public getAssignmentsByAgent(agentId: string): TaskAssignment[] {
    return Array.from(this.assignments.values())
      .filter(assignment => assignment.agentId === agentId);
  }

  public getCoordinatorStats(): {
    queueStats: TaskQueueStats;
    assignmentCount: number;
    activeAgents: number;
  } {
    return {
      queueStats: this.taskQueue.getStats(),
      assignmentCount: this.assignments.size,
      activeAgents: this.agentManager.getAgentCount()
    };
  }

  public startHeartbeat(): void {
    if (this.heartbeatInterval) {
      clearInterval(this.heartbeatInterval);
    }

    this.heartbeatInterval = setInterval(() => {
      this.sendHeartbeats();
    }, this.options.heartbeatInterval);
  }

  private sendHeartbeats(): void {
    const agents = this.agentManager.getAllAgents();
    for (const agent of agents) {
      const heartbeat = MessageFactory.createHeartbeatMessage('coordinator');
      heartbeat.header.destination = agent.getId();
      this.communicationChannel.sendMessage(heartbeat)
        .catch(() => {
          // Ignore heartbeat failures
        });
    }
  }

  public stopHeartbeat(): void {
    if (this.heartbeatInterval) {
      clearInterval(this.heartbeatInterval);
      this.heartbeatInterval = undefined;
    }
  }

  public shutdown(): void {
    this.stopHeartbeat();
    this.assignments.clear();
    this.emit('shutdown');
  }
}