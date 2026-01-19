import express from 'express';
import { createServer } from 'http';
import { Server as SocketIOServer } from 'socket.io';
import cors from 'cors';
import helmet from 'helmet';
import path from 'path';
import { AgentManager } from '../agents/AgentManager';
import { TaskQueue } from '../tasks/TaskQueue';
import { TaskCoordinator } from '../tasks/TaskCoordinator';
import { CommunicationChannel } from '../communication/CommunicationChannel';
import { Logger } from '../utils/Logger';

export interface WebServerOptions {
  port?: number;
  enableCors?: boolean;
  enableStaticFiles?: boolean;
  staticFilesPath?: string;
}

export class WebServer {
  private app: express.Application;
  private server: any;
  private io: SocketIOServer;
  private agentManager: AgentManager;
  private taskQueue: TaskQueue;
  private taskCoordinator: TaskCoordinator;
  private communicationChannel: CommunicationChannel;
  private logger: Logger;
  private options: Required<WebServerOptions>;

  constructor(
    agentManager: AgentManager,
    taskQueue: TaskQueue,
    taskCoordinator: TaskCoordinator,
    communicationChannel: CommunicationChannel,
    options: WebServerOptions = {}
  ) {
    this.agentManager = agentManager;
    this.taskQueue = taskQueue;
    this.taskCoordinator = taskCoordinator;
    this.communicationChannel = communicationChannel;
    this.logger = new Logger('WebServer');
    
    this.options = {
      port: 3000,
      enableCors: true,
      enableStaticFiles: true,
      staticFilesPath: path.join(__dirname, 'public'),
      ...options
    };

    this.setupExpress();
    this.setupSocketIO();
    this.setupRoutes();
    this.setupEventListeners();
  }

  private setupExpress(): void {
    this.app = express();
    
    // Security middleware
    this.app.use(helmet());
    
    // CORS
    if (this.options.enableCors) {
      this.app.use(cors());
    }
    
    // Body parsing
    this.app.use(express.json());
    this.app.use(express.urlencoded({ extended: true }));
    
    // Static files
    if (this.options.enableStaticFiles) {
      this.app.use(express.static(this.options.staticFilesPath));
    }
  }

  private setupSocketIO(): void {
    this.server = createServer(this.app);
    this.io = new SocketIOServer(this.server, {
      cors: {
        origin: "*",
        methods: ["GET", "POST"]
      }
    });
  }

  private setupRoutes(): void {
    // Health check
    this.app.get('/api/health', (req, res) => {
      res.json({ status: 'healthy', timestamp: new Date().toISOString() });
    });

    // Agent management routes
    this.app.get('/api/agents', (req, res) => {
      try {
        const agents = this.agentManager.getAgentStatuses();
        res.json(agents);
      } catch (error) {
        this.logger.error('Error fetching agents', error);
        res.status(500).json({ error: 'Failed to fetch agents' });
      }
    });

    this.app.get('/api/agents/:id', (req, res) => {
      try {
        const agent = this.agentManager.getAgent(req.params.id);
        if (agent) {
          res.json(agent.getStatus());
        } else {
          res.status(404).json({ error: 'Agent not found' });
        }
      } catch (error) {
        this.logger.error('Error fetching agent', error);
        res.status(500).json({ error: 'Failed to fetch agent' });
      }
    });

    // Task management routes
    this.app.get('/api/tasks', (req, res) => {
      try {
        const tasks = this.taskQueue.getAllTasks();
        res.json(tasks);
      } catch (error) {
        this.logger.error('Error fetching tasks', error);
        res.status(500).json({ error: 'Failed to fetch tasks' });
      }
    });

    this.app.get('/api/tasks/:id', (req, res) => {
      try {
        const task = this.taskQueue.getTask(req.params.id);
        if (task) {
          res.json(task);
        } else {
          res.status(404).json({ error: 'Task not found' });
        }
      } catch (error) {
        this.logger.error('Error fetching task', error);
        res.status(500).json({ error: 'Failed to fetch task' });
      }
    });

    this.app.post('/api/tasks', (req, res) => {
      try {
        const { description, data, requirements } = req.body;
        
        if (!description || !requirements) {
          return res.status(400).json({ error: 'Description and requirements are required' });
        }

        const task = this.taskCoordinator.createTask(description, data, requirements);
        res.status(201).json(task);
      } catch (error) {
        this.logger.error('Error creating task', error);
        res.status(500).json({ error: 'Failed to create task' });
      }
    });

    this.app.delete('/api/tasks/:id', (req, res) => {
      try {
        const success = this.taskQueue.cancelTask(req.params.id);
        if (success) {
          res.json({ message: 'Task cancelled successfully' });
        } else {
          res.status(404).json({ error: 'Task not found or cannot be cancelled' });
        }
      } catch (error) {
        this.logger.error('Error cancelling task', error);
        res.status(500).json({ error: 'Failed to cancel task' });
      }
    });

    this.app.post('/api/tasks/:id/retry', (req, res) => {
      try {
        const success = this.taskQueue.retryTask(req.params.id);
        if (success) {
          res.json({ message: 'Task retry scheduled successfully' });
        } else {
          res.status(404).json({ error: 'Task not found or cannot be retried' });
        }
      } catch (error) {
        this.logger.error('Error retrying task', error);
        res.status(500).json({ error: 'Failed to retry task' });
      }
    });

    // Statistics routes
    this.app.get('/api/stats', (req, res) => {
      try {
        const stats = {
          agents: this.agentManager.getAgentCount(),
          tasks: this.taskQueue.getStats(),
          coordinator: this.taskCoordinator.getCoordinatorStats(),
          system: {
            uptime: process.uptime(),
            memoryUsage: process.memoryUsage(),
            timestamp: new Date().toISOString()
          }
        };
        res.json(stats);
      } catch (error) {
        this.logger.error('Error fetching stats', error);
        res.status(500).json({ error: 'Failed to fetch stats' });
      }
    });

    // Serve the main HTML file for any other route
    this.app.get('*', (req, res) => {
      if (this.options.enableStaticFiles) {
        res.sendFile(path.join(this.options.staticFilesPath, 'index.html'));
      } else {
        res.json({ message: 'Multi AI Agent API Server' });
      }
    });
  }

  private setupEventListeners(): void {
    // Agent manager events
    this.agentManager.on('agentRegistered', (agent) => {
      this.io.emit('agentRegistered', agent.getStatus());
    });

    this.agentManager.on('agentUnregistered', (agent) => {
      this.io.emit('agentUnregistered', agent.getStatus());
    });

    this.agentManager.on('agentStatusChanged', (agent, status) => {
      this.io.emit('agentStatusChanged', agent.getStatus());
    });

    // Task queue events
    this.taskQueue.on('taskAdded', (task) => {
      this.io.emit('taskAdded', task);
    });

    this.taskQueue.on('taskStarted', (task) => {
      this.io.emit('taskStarted', task);
    });

    this.taskQueue.on('taskCompleted', (task, result) => {
      this.io.emit('taskCompleted', task, result);
    });

    this.taskQueue.on('taskFailed', (task, error) => {
      this.io.emit('taskFailed', task, error);
    });

    // Socket.IO connection handling
    this.io.on('connection', (socket) => {
      this.logger.info(`Client connected: ${socket.id}`);

      // Send current state to new client
      socket.emit('initialState', {
        agents: this.agentManager.getAgentStatuses(),
        tasks: this.taskQueue.getAllTasks(),
        stats: this.taskCoordinator.getCoordinatorStats()
      });

      // Handle task creation via socket
      socket.on('createTask', (data) => {
        try {
          const task = this.taskCoordinator.createTask(data.description, data.data, data.requirements);
          socket.emit('taskCreated', task);
        } catch (error) {
          socket.emit('taskCreationError', { error: error.message });
        }
      });

      // Handle task cancellation via socket
      socket.on('cancelTask', (taskId) => {
        try {
          const success = this.taskQueue.cancelTask(taskId);
          socket.emit('taskCancellationResult', { taskId, success });
        } catch (error) {
          socket.emit('taskCancellationError', { taskId, error: error.message });
        }
      });

      socket.on('disconnect', () => {
        this.logger.info(`Client disconnected: ${socket.id}`);
      });
    });
  }

  public start(): Promise<void> {
    return new Promise((resolve, reject) => {
      this.server.listen(this.options.port, () => {
        this.logger.info(`Web server started on port ${this.options.port}`);
        resolve();
      });

      this.server.on('error', (error: any) => {
        this.logger.error('Server error', error);
        reject(error);
      });
    });
  }

  public stop(): Promise<void> {
    return new Promise((resolve) => {
      this.server.close(() => {
        this.logger.info('Web server stopped');
        resolve();
      });
    });
  }

  public getApp(): express.Application {
    return this.app;
  }

  public getIO(): SocketIOServer {
    return this.io;
  }
}