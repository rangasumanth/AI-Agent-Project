import { v4 as uuidv4 } from 'uuid';

export interface MessageHeader {
  id: string;
  timestamp: Date;
  source: string;
  destination?: string;
  type: 'task' | 'status' | 'heartbeat' | 'error' | 'response';
  priority: 'low' | 'medium' | 'high' | 'critical';
}

export interface MessagePayload {
  action?: string;
  data?: any;
  error?: string;
  metadata?: {
    [key: string]: any;
  };
}

export interface Message {
  header: MessageHeader;
  payload: MessagePayload;
}

export class MessageBuilder {
  private header: Partial<MessageHeader> = {};

  constructor(source: string) {
    this.header.id = uuidv4();
    this.header.timestamp = new Date();
    this.header.source = source;
    this.header.priority = 'medium';
  }

  public to(destination: string): MessageBuilder {
    this.header.destination = destination;
    return this;
  }

  public withType(type: MessageHeader['type']): MessageBuilder {
    this.header.type = type;
    return this;
  }

  public withPriority(priority: MessageHeader['priority']): MessageBuilder {
    this.header.priority = priority;
    return this;
  }

  public withPayload(payload: MessagePayload): MessageBuilder {
    this.payload = payload;
    return this;
  }

  public build(): Message {
    if (!this.header.source || !this.header.type) {
      throw new Error('Message must have a source and type');
    }

    return {
      header: this.header as MessageHeader,
      payload: this.payload || {}
    };
  }
}

export class MessageFactory {
  public static createTaskMessage(
    source: string,
    destination: string,
    taskData: any
  ): Message {
    return new MessageBuilder(source)
      .to(destination)
      .withType('task')
      .withPayload({
        action: 'process_task',
        data: taskData,
        metadata: {
          timestamp: new Date().toISOString(),
          requiresResponse: true
        }
      })
      .build();
  }

  public static createStatusMessage(
    source: string,
    destination: string,
    status: string,
    data?: any
  ): Message {
    return new MessageBuilder(source)
      .to(destination)
      .withType('status')
      .withPayload({
        action: 'update_status',
        data: {
          status,
          ...data
        }
      })
      .build();
  }

  public static createHeartbeatMessage(source: string): Message {
    return new MessageBuilder(source)
      .withType('heartbeat')
      .withPayload({
        action: 'heartbeat',
        data: {
          timestamp: new Date().toISOString(),
          status: 'alive'
        }
      })
      .build();
  }

  public static createErrorMessage(
    source: string,
    destination: string,
    error: string,
    errorCode?: string
  ): Message {
    return new MessageBuilder(source)
      .to(destination)
      .withType('error')
      .withPriority('high')
      .withPayload({
        action: 'error',
        error,
        metadata: {
          errorCode,
          timestamp: new Date().toISOString()
        }
      })
      .build();
  }

  public static createResponseMessage(
    source: string,
    destination: string,
    responseData: any,
    originalMessageId?: string
  ): Message {
    return new MessageBuilder(source)
      .to(destination)
      .withType('response')
      .withPayload({
        action: 'response',
        data: responseData,
        metadata: {
          originalMessageId,
          timestamp: new Date().toISOString()
        }
      })
      .build();
  }
}