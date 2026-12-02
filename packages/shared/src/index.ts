export enum Role { ADMIN = "ADMIN", MANAGER = "MANAGER", IT_HELPDESK = "IT_HELPDESK", SECURITY_ANALYST = "SECURITY_ANALYST", USER = "USER" }
export enum PatchSeverity { LOW = "LOW", MEDIUM = "MEDIUM", HIGH = "HIGH", CRITICAL = "CRITICAL" }
export enum PlanStatus { DRAFT = "DRAFT", PENDING_APPROVAL = "PENDING_APPROVAL", APPROVED = "APPROVED", REJECTED = "REJECTED", CHANGES_REQUESTED = "CHANGES_REQUESTED", DEPLOYING = "DEPLOYING", COMPLETED = "COMPLETED", FAILED = "FAILED", ROLLED_BACK = "ROLLED_BACK" }
export enum TaskStatus { PENDING = "PENDING", DOWNLOADING = "DOWNLOADING", INSTALLING = "INSTALLING", WAITING_RESTART = "WAITING_RESTART", SUCCESS = "SUCCESS", FAILED = "FAILED", ROLLBACKED = "ROLLBACKED" }
export enum DeploymentMode { SIMULATION = "SIMULATION", WINDOWS_INSTALL = "WINDOWS_INSTALL" }
export enum AgentInstallStatus { QUEUED = "QUEUED", AWAITING_USER = "AWAITING_USER", DECLINED = "DECLINED", CANCELLED = "CANCELLED", TIMED_OUT = "TIMED_OUT", DOWNLOADING = "DOWNLOADING", INSTALLING = "INSTALLING", INSTALLED = "INSTALLED", RESTART_REQUIRED = "RESTART_REQUIRED", FAILED = "FAILED" }
export enum TicketStatus { OPEN = "OPEN", IN_PROGRESS = "IN_PROGRESS", WAITING_USER = "WAITING_USER", RESOLVED = "RESOLVED", CLOSED = "CLOSED" }
export enum DeviceStatus { ONLINE = "ONLINE", OFFLINE = "OFFLINE", NEEDS_ATTENTION = "NEEDS_ATTENTION" }
export enum AgentScanOutcome { SUCCESS = "SUCCESS", NO_UPDATES = "NO_UPDATES", ERROR = "ERROR" }

export interface User { id: string; email: string; name: string; role: Role }
export interface Device { id: string; hostname: string; operatingSystem: string; status: DeviceStatus; owner?: User }
export interface Patch { id: string; code: string; title: string; severity: PatchSeverity; releasedAt: string }
export interface DeploymentPlan { id: string; name: string; status: PlanStatus; mode: DeploymentMode; scheduledAt?: string; createdBy: User }
export interface Ticket { id: string; title: string; description: string; status: TicketStatus; createdBy: User }
export interface WindowsUpdateFinding { updateId: string; title: string; kbArticleIds: string[]; categories: string[]; rebootRequired: boolean }
export interface AgentScanResult { protocolVersion: 1; scanId: string; agentVersion: string; os: { name: string; version: string; architecture: string }; startedAt: string; completedAt: string; outcome: AgentScanOutcome; updates: WindowsUpdateFinding[]; error?: string }
export interface WindowsInstallMapping { deviceId: string; patchId: string; updateId: string }
export interface AgentInstallWork { id: string; taskId: string; deviceId: string; hostname: string; updateId: string; title: string; planName: string; expiresAt: string }

export * from "./agent-enrollment";
