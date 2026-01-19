import { EventEmitter } from 'events';
import { Message, MessageFactory } from './Message';
import { CommunicationChannel } from './CommunicationChannel';

export interface BrokerOptions {
  enableRouting?: boolean;
  enableBroadcast?: boolean;
  maxQueueSize?: number;
}

export class Broker extends EventEmitter {
  private channels: Map<string, CommunicationChannel> = new Map();
  private subscriptions: Map<string, Set<string>> = new Map(); // topic -> agentIds
  private messageQueue: Message[] = [];
  private options: Required<BrokerOptions>;

  constructor(options: BrokerOptions = {}) {
    super();
    this.options = {
      enableRouting: true,
      enableBroadcast: true,
      maxQueueSize: 1000,
      ...options
    };
  }

  public registerChannel(agentId: string, channel: CommunicationChannel): void {
    this.channels.set(agentId, channel);
    
    // Register message handlers for the channel
    channel.on('messageReceived', (message: Message) => {
      this.handleIncomingMessage(message);
    });

    channel.on('messageToSend', (message: Message, timeoutId: NodeJS.Timeout) => {
      this.routeMessage(message, timeoutId);
    });

    this.emit('channelRegistered', agentId, channel);
  }

  public unregisterChannel(agentId: string): void {
    const channel = this.channels.get(agentId);
    if (channel) {
      channel.shutdown();
      this.channels.delete(agentId);
      this.subscriptions.delete(agentId);
      this.emit('channelUnregistered', agentId);
    }
  }

  public subscribe(agentId: string, topic: string): void {
    if (!this.subscriptions.has(topic)) {
      this.subscriptions.set(topic, new Set());
    }
    this.subscriptions.get(topic)!.add(agentId);
    this.emit('subscribed', agentId, topic);
  }

  public unsubscribe(agentId: string, topic: string): void {
    const agents = this.subscriptions.get(topic);
    if (agents) {
      agents.delete(agentId);
      if (agents.size === 0) {
        this.subscriptions.delete(topic);
      }
    }
    this.emit('unsubscribed', agentId, topic);
  }

  public publish(topic: string, message: Message): void {
    const agents = this.subscriptions.get(topic);
    if (agents && agents.size > 0) {
      for (const agentId of agents) {
        const channel = this.channels.get(agentId);
        if (channel) {
          channel.receiveMessage({
            ...message,
            header: {
              ...message.header,
              destination: agentId
            }
          });
        }
      }
      this.emit('messagePublished', topic, message, agents.size);
    } else {
      this.emit('noSubscribers', topic, message);
    }
  }

  public broadcast(source: string, message: Message): void {
    if (!this.options.enableBroadcast) {
      return;
    }

    const broadcastMessage = {
      ...message,
      header: {
        ...message.header,
        destination: undefined
      }
    };

    for (const [agentId, channel] of this.channels) {
      if (agentId !== source) {
        channel.receiveMessage({
          ...broadcastMessage,
          header: {
            ...broadcastMessage.header,
            destination: agentId
          }
        });
      }
    }

    this.emit('messageBroadcast', broadcastMessage, this.channels.size - 1);
  }

  public sendToAgent(source: string, destination: string, message: Message): void {
    const channel = this.channels.get(destination);
    if (channel) {
      channel.receiveMessage({
        ...message,
        header: {
          ...message.header,
          source,
          destination
        }
      });
      this.emit('messageDelivered', destination, message);
    } else {
      this.emit('agentNotFound', destination, message);
    }
  }

  public routeMessage(message: Message, timeoutId: NodeJS.Timeout): void {
    if (!this.options.enableRouting) {
      return;
    }

    const channel = this.channels.get(message.header.destination || '');
    if (channel) {
      channel.receiveMessage(message);
      clearTimeout(timeoutId);
      this.emit('messageRouted', message);
    } else {
      // Queue the message if destination is not available
      this.queueMessage(message);
      this.emit('messageQueued', message);
    }
  }

  private handleIncomingMessage(message: Message): void {
    this.emit('messageProcessed', message);

    // Handle different message types
    switch (message.header.type) {
      case 'heartbeat':
        this.handleHeartbeat(message);
        break;
      case 'error':
        this.handleError(message);
        break;
      default:
        this.emit('messageHandled', message);
    }
  }

  private handleHeartbeat(message: Message): void {
    this.emit('heartbeatReceived', message);
  }

  private handleError(message: Message): void {
    this.emit('errorReceived', message);
  }

  private queueMessage(message: Message): void {
    if (this.messageQueue.length >= this.options.maxQueueSize) {
      // Remove oldest message if queue is full
      this.messageQueue.shift();
      this.emit('queueOverflow', message);
    }

    this.messageQueue.push(message);
    this.emit('messageQueued', message);
  }

  public processQueuedMessages(): void {
    const messagesToProcess = [...this.messageQueue];
    this.messageQueue = [];

    for (const message of messagesToProcess) {
      this.routeMessage(message, setTimeout(() => {}, 0));
    }

    if (messagesToProcess.length > 0) {
      this.emit('queueProcessed', messagesToProcess.length);
    }
  }

  public getQueueSize(): number {
    return this.messageQueue.length;
  }

  public getChannelCount(): number {
    return this.channels.size;
  }

  public getSubscriptionCount(): number {
    let count = 0;
    for (const agents of this.subscriptions.values()) {
      count += agents.size;
    }
    return count;
  }

  public getBrokerStats(): {
    channels: number;
    subscriptions: number;
    queueSize: number;
  } {
    return {
      channels: this.getChannelCount(),
      subscriptions: this.getSubscriptionCount(),
      queueSize: this.getQueueSize()
    };
  }

  public shutdown(): void {
    this.messageQueue = [];
    for (const [agentId, channel] of this.channels) {
      channel.shutdown();
    }
    this.channels.clear();
    this.subscriptions.clear();
    this.emit('shutdown');
  }
}