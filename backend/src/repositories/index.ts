import type { Db } from '../db/database';
import { AgentHistoryRepository } from './agent-history.repository';
import { AnswerStatsRepository } from './answer-stats.repository';
import { AuditRepository } from './audit.repository';
import { EvalRepository } from './eval.repository';
import { FeedbackRepository } from './feedback.repository';
import { FileRepository } from './file.repository';
import { ImprovementProposalRepository } from './improvement-proposal.repository';
import { ProposalRejectionRepository } from './proposal-rejection.repository';
import { MessageRepository } from './message.repository';
import { SessionRepository } from './session.repository';
import { SettingsRepository } from './settings.repository';
import { UserRepository } from './user.repository';

export interface Repositories {
  users: UserRepository;
  sessions: SessionRepository;
  messages: MessageRepository;
  files: FileRepository;
  settings: SettingsRepository;
  audit: AuditRepository;
  feedback: FeedbackRepository;
  answerStats: AnswerStatsRepository;
  agentHistory: AgentHistoryRepository;
  evals: EvalRepository;
  proposals: ImprovementProposalRepository;
  rejections: ProposalRejectionRepository;
}

export function createRepositories(db: Db): Repositories {
  return {
    users: new UserRepository(db),
    sessions: new SessionRepository(db),
    messages: new MessageRepository(db),
    files: new FileRepository(db),
    settings: new SettingsRepository(db),
    audit: new AuditRepository(db),
    feedback: new FeedbackRepository(db),
    answerStats: new AnswerStatsRepository(db),
    agentHistory: new AgentHistoryRepository(db),
    evals: new EvalRepository(db),
    proposals: new ImprovementProposalRepository(db),
    rejections: new ProposalRejectionRepository(db),
  };
}
