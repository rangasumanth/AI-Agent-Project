import { EventEmitter } from 'events';
import { Message, MessageFactory } from './Message';

export interface CommunicationOptions {
  maxRetries?: number;
  timeout?: number;
  heartbeatInterval?: number;
}

export interface MessageHandler {
  (message: Message): Promise<void>;
}

export class CommunicationChannel extends EventEmitter {
  private messageHandlers: Map<string, MessageHandler[]> = new Map();
  private pendingMessages: Map<string, { resolve: Function; reject: Function }> = new Map();
  private options: Required<CommunicationOptions>;
  private heartbeatInterval?: NodeJS.Timeout;

  constructor(options: CommunicationOptions = {}) {
    super();
    this.options = {
      maxRetries: 3,
      timeout: 5000,
      heartbeatInterval: 30000,
      ...options
    };
  }

  public registerHandler(messageType: string, handler: MessageHandler): void {
    if (!this.messageHandlers.has(messageType)) {
      this.messageHandlers.set(messageType, []);
    }
    this.messageHandlers.get(messageType)!.push(handler);
    this.emit('handlerRegistered', messageType);
  }

  public unregisterHandler(messageType: string, handler: MessageHandler): void {
    const handlers = this.messageHandlers.get(messageType);
    if (handlers) {
      const index = handlers.indexOf(handler);
      if (index > -1) {
        handlers.splice(index, 1);
        if (handlers.length === 0) {
          this.messageHandlers.delete(messageType);
        }
      }
    }
  }

  public async sendMessage(message: Message): Promise<any> {
    return new Promise((resolve, reject) => {
      const messageId = message.header.id;
      
      // Store the promise for response handling
      this.pendingMessages.set(messageId, { resolve, reject });

      // Set timeout for response
      const timeoutId = setTimeout(() => {
        this.pendingMessages.delete(messageId);
        reject(new Error(`Message ${messageId} timed out`));
      }, this.options.timeout);

      // Emit the message for sending
      this.emit('messageToSend', message, timeoutId);
    });
  }

  public async sendRequest(
    source: string,
    destination: string,
    action: string,
    data: any
  ): Promise<any> {
    const message = new MessageBuilder(source)
      .to(destination)
      .withType('task')
      .withPayload({
        action,
        data,
        metadata: {
          requiresResponse: true,
          timestamp: new Date().toISOString()
        }
      })
      .build();

    return this.sendMessage(message);
  }

  public receiveMessage(message: Message): void {
    this.emit('messageReceived', message);

    // Handle response messages
    if (message.header.type === 'response') {
      this.handleResponse(message);
      return;
    }

    // Process message with registered handlers
    const handlers = this.messageHandlers.get(message.header.type);
    if (handlers && handlers.length > 0) {
      this.processMessageWithHandlers(message, handlers);
    } else {
      this.emit('unhandledMessage', message);
    }
  }

  private handleResponse(message: Message): void {
    const messageId = message.header.metadata?.originalMessageId;
    if (messageId && this.pendingMessages.has(messageId)) {
      const pending = this.pendingMessages.get(messageId)!;
      this.pendingMessages.delete(messageId);
      pending.resolve(message.payload.data);
    }
  }

  private async processMessageWithHandlers(
    message: Message,
    handlers: MessageHandler[]
  ): Promise<void> {
    const errors: Error[] = [];
    
    for (const handler of handlers) {
      try {
        await handler(message);
        return; // Success, stop processing other handlers
      } catch (error) {
        errors.push(error instanceof Error ? error : new Error(String(error)));
        this.emit('handlerError', message, error);
      }
    }

    // If all handlers failed, send error response
    if (errors.length > 0) {
      this.emit('handlerFailure', message, errors);
    }
  }

  public startHeartbeat(source: string): void {
    if (this.heartbeatInterval) {
      clearInterval(this.heartbeatInterval);
    }

    this.heartbeatInterval = setInterval(() => {
      const heartbeat = MessageFactory.createHeartbeatMessage(source);
      this.emit('heartbeat', heartbeat);
    }, this.options.heartbeatInterval);
  }

  public stopHeartbeat(): void {
    if (this.heartbeatInterval) {
      clearInterval(this.heartbeatInterval);
      this.heartbeatInterval = undefined;
    }
  }

  public getPendingMessageCount(): number {
    return this.pendingMessages.size;
  }

  public clearPendingMessages(): void {
    this.pendingMessages.clear();
  }

  public shutdown(): void {
    this.stopHeartbeat();
    this.clearPendingMessages();
    this.messageHandlers.clear();
    this.emit('shutdown');
  }
}

// Import MessageBuilder at the top to avoid circular dependency
import { MessageBuilder } from './Message';