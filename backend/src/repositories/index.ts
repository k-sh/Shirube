import type { Db } from '../db/database';
import { AuditRepository } from './audit.repository';
import { FeedbackRepository } from './feedback.repository';
import { FileRepository } from './file.repository';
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
  };
}
