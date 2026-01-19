import { BaseAgent, AgentStatus } from './BaseAgent';
import { Logger } from '../utils/Logger';
import { EventEmitter } from 'events';

export interface AgentRegistration {
  agent: BaseAgent;
  registeredAt: Date;
}

export class AgentManager extends EventEmitter {
  private agents: Map<string, AgentRegistration> = new Map();
  private logger: Logger;

  constructor() {
    super();
    this.logger = new Logger('AgentManager');
  }

  public registerAgent(agent: BaseAgent): void {
    const registration: AgentRegistration = {
      agent,
      registeredAt: new Date()
    };

    this.agents.set(agent.getId(), registration);
    this.logger.info(`Agent registered: ${agent.getName()} (${agent.getId()})`);
    this.emit('agentRegistered', agent);
  }

  public unregisterAgent(agentId: string): boolean {
    const registration = this.agents.get(agentId);
    if (registration) {
      this.agents.delete(agentId);
      this.logger.info(`Agent unregistered: ${registration.agent.getName()} (${agentId})`);
      this.emit('agentUnregistered', registration.agent);
      return true;
    }
    return false;
  }

  public getAgent(agentId: string): BaseAgent | undefined {
    const registration = this.agents.get(agentId);
    return registration?.agent;
  }

  public getAllAgents(): BaseAgent[] {
    return Array.from(this.agents.values()).map(reg => reg.agent);
  }

  public getAgentsByType(type: string): BaseAgent[] {
    return this.getAllAgents().filter(agent => agent.getType() === type);
  }

  public getAgentsByCapability(capability: string): BaseAgent[] {
    return this.getAllAgents().filter(agent => agent.hasCapability(capability));
  }

  public getAvailableAgents(): BaseAgent[] {
    return this.getAllAgents().filter(agent => agent.getStatus().status === 'idle');
  }

  public getAgentStatuses(): AgentStatus[] {
    return this.getAllAgents().map(agent => agent.getStatus());
  }

  public updateAgentStatus(agentId: string, status: AgentStatus['status']): boolean {
    const agent = this.getAgent(agentId);
    if (agent) {
      agent.updateStatus(status);
      this.logger.info(`Agent ${agent.getName()} status updated to: ${status}`);
      this.emit('agentStatusChanged', agent, status);
      return true;
    }
    return false;
  }

  public findBestAgentForTask(requiredCapabilities: string[]): BaseAgent | null {
    const capableAgents = this.getAgentsByCapability(requiredCapabilities[0]);
    
    if (capableAgents.length === 0) {
      return null;
    }

    // Prefer available agents
    const availableAgents = capableAgents.filter(agent => agent.getStatus().status === 'idle');
    if (availableAgents.length > 0) {
      // Return the first available agent (could be enhanced with more sophisticated selection)
      return availableAgents[0];
    }

    // If no available agents, return the first capable one
    return capableAgents[0];
  }

  public getAgentCount(): number {
    return this.agents.size;
  }

  public getAgentCountByType(): { [type: string]: number } {
    const counts: { [type: string]: number } = {};
    this.getAllAgents().forEach(agent => {
      const type = agent.getType();
      counts[type] = (counts[type] || 0) + 1;
    });
    return counts;
  }

  public getAgentCountByCapability(): { [capability: string]: number } {
    const counts: { [capability: string]: number } = {};
    this.getAllAgents().forEach(agent => {
      agent.getCapabilitiesList().forEach(capability => {
        counts[capability] = (counts[capability] || 0) + 1;
      });
    });
    return counts;
  }

  public shutdown(): void {
    this.agents.clear();
    this.logger.info('AgentManager shutdown completed');
    this.emit('shutdown');
  }
}