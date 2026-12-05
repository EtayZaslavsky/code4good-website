// Database schema (Drizzle ORM). One table per website form; every answer is a typed column.
// After changing this file: `npm run db:generate` (writes a SQL migration to drizzle/),
// review it, then `npm run db:migrate`.
import { sql } from 'drizzle-orm';
import { pgTable, pgEnum, bigint, varchar, text, boolean, smallint, timestamp, jsonb, index, check } from 'drizzle-orm/pg-core';

export const studentTrack = pgEnum('student_track', ['CS-Entrepreneurship', 'CS-Cognition', 'CS-Single', 'CS-Masters']);
export const mentorAvailability = pgEnum('mentor_availability', ['semester', 'pointintime']);

// Columns every registration table has.
const common = () => ({
  id: bigint('id', { mode: 'number' }).primaryKey().generatedAlwaysAsIdentity(),
  created_at: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  name: varchar('name', { length: 120 }).notNull(),
  phone: varchar('phone', { length: 25 }).notNull(),
});
const meta = () => ({
  ip_hash: varchar('ip_hash', { length: 64 }),
  user_agent: varchar('user_agent', { length: 300 }),
});
const applicationFields = ({ required = false } = {}) => {
  const field = (column) => required ? column.notNull() : column;
  return {
    email: field(varchar('email', { length: 254 })),
    track: field(studentTrack('track')),
    year: field(smallint('year')),
    industry_exp: field(boolean('industry_exp')),
    industry_roles: varchar('industry_roles', { length: 3000 }),
    side_project: boolean('side_project'),
    project_details: varchar('project_details', { length: 3000 }),
    grade_intro: grade('grade_intro'),
    grade_ds: grade('grade_ds'),
    grade_c: grade('grade_c'),
    grade_adv: grade('grade_adv'),
    grade_algo: grade('grade_algo'),
    extra_skills: varchar('extra_skills', { length: 3000 }),
    leadership_exp: field(boolean('leadership_exp')),
    leadership_details: varchar('leadership_details', { length: 3000 }),
    product_lead: boolean('product_lead'),
    product_lead_why: varchar('product_lead_why', { length: 3000 }),
    task_preferences: field(varchar('task_preferences', { length: 3000 })),
    least_interested: varchar('least_interested', { length: 3000 }), // added December 2026; older rows are null
    motivation: field(varchar('motivation', { length: 3000 })),
    one_liner: field(varchar('one_liner', { length: 300 })),
    // LinkedIn link. Rows from before December 2026 may hold a CV link here instead.
    // The form requires at least one of links / cv_link.
    links: varchar('links', { length: 500 }),
    cv_link: varchar('cv_link', { length: 500 }),
    // Up to 3 project repositories: [{ url, description }]
    repos: jsonb('repos').$type(),
    // A chat with an AI development tool the applicant is proud of: a share link and/or the pasted chat.
    // Since December 2026 ai_chat_text holds the answer to "how do you use AI in development?";
    // ai_chat_url is no longer asked and keeps older rows.
    ai_chat_url: varchar('ai_chat_url', { length: 500 }),
    ai_chat_text: varchar('ai_chat_text', { length: 20000 }),
    anything_else: varchar('anything_else', { length: 3000 }),
    // The AI-agent challenge from the site's terminal: solved (answer checked by the API), the
    // provider-hosted share link of the AI session, what they'd change in the agent's setup (harness;
    // until December 2026 this column held "one rule you'd add"), and which part they'd keep from AI.
    challenge_solved: boolean('challenge_solved'),
    challenge_share_url: varchar('challenge_share_url', { length: 500 }),
    challenge_rule: varchar('challenge_rule', { length: 1000 }),
    challenge_human: varchar('challenge_human', { length: 1000 }),
    // Their "ask the coordinator" session id: join to coordinator_questions.session_id to read their questions.
    coordinator_session: varchar('coordinator_session', { length: 36 }),
  };
};
const grade = (col) => smallint(col);
const gradeCheck = (t, col) => check(`${col}_range`, sql`${t[col]} between 0 and 100`);
const applicationChecks = (t) => [
  check('year_range', sql`${t.year} between 1 and 4`),
  ...['grade_intro', 'grade_ds', 'grade_c', 'grade_adv', 'grade_algo'].map((c) => gradeCheck(t, c)),
  check('links_http', sql`${t.links} ~* '^https?://'`),
  check('cv_link_http', sql`${t.cv_link} ~* '^https?://'`),
  check('ai_chat_url_http', sql`${t.ai_chat_url} ~* '^https?://'`),
  check('challenge_share_url_https', sql`${t.challenge_share_url} ~* '^https://'`),
];

export const students = pgTable('student_registrations', {
  ...common(),
  ...applicationFields({ required: true }),
  tech_lead: boolean('tech_lead'),
  tech_lead_why: varchar('tech_lead_why', { length: 3000 }),
  ...meta(),
}, (t) => [
  ...applicationChecks(t),
  index('student_registrations_created_idx').on(t.created_at),
  index('student_registrations_ip_idx').on(t.ip_hash, t.created_at),
]);

export const teamLeads = pgTable('teamlead_registrations', {
  ...common(),
  ...applicationFields(),
  // program and teamlead_links are no longer asked (December 2026); kept for older rows.
  program: varchar('program', { length: 200 }),
  experience: varchar('experience', { length: 3000 }),
  teamlead_links: varchar('teamlead_links', { length: 500 }),
  tech_lead: boolean('tech_lead'),
  tech_lead_why: varchar('tech_lead_why', { length: 3000 }),
  ...meta(),
}, (t) => [
  ...applicationChecks(t),
  index('teamlead_registrations_ip_idx').on(t.ip_hash, t.created_at),
]);

export const ngos = pgTable('ngo_registrations', {
  ...common(),
  org_name: varchar('org_name', { length: 200 }).notNull(),
  email: varchar('email', { length: 254 }),
  need: varchar('need', { length: 5000 }).notNull(),
  ...meta(),
}, (t) => [index('ngo_registrations_ip_idx').on(t.ip_hash, t.created_at)]);

export const mentors = pgTable('mentor_registrations', {
  ...common(),
  email: varchar('email', { length: 254 }),
  expertise: varchar('expertise', { length: 300 }), // "what I'm best at"
  availability: mentorAvailability('availability'),
  links: varchar('links', { length: 500 }),
  // 2027 projects they'd like to mentor (lib/registration.js MENTOR_PROJECTS), e.g. ["hagal", "iolr"].
  projects: jsonb('projects').$type(),
  // Would they give a class at the team lead training in February?
  teach_class: boolean('teach_class'),
  ...meta(),
}, (t) => [index('mentor_registrations_ip_idx').on(t.ip_hash, t.created_at)]);

// Questions candidates asked the simulated NGO coordinator in the site's terminal (lib/coordinator.js).
// Not a registration form, so it isn't in TABLES.
export const coordinatorQuestions = pgTable('coordinator_questions', {
  id: bigint('id', { mode: 'number' }).primaryKey().generatedAlwaysAsIdentity(),
  created_at: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  session_id: varchar('session_id', { length: 36 }).notNull(),
  question: varchar('question', { length: 500 }).notNull(),
  answer: varchar('answer', { length: 4000 }).notNull(),
  model: varchar('model', { length: 60 }),
  ip_hash: varchar('ip_hash', { length: 64 }),
}, (t) => [
  index('coordinator_questions_session_idx').on(t.session_id, t.id),
  index('coordinator_questions_ip_idx').on(t.ip_hash, t.created_at),
]);

// "Found a problem? Tell us" (the side button on every page): lib/feedback.js.
export const siteFeedback = pgTable('site_feedback', {
  id: bigint('id', { mode: 'number' }).primaryKey().generatedAlwaysAsIdentity(),
  created_at: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  message: varchar('message', { length: 2000 }).notNull(),
  contact: varchar('contact', { length: 254 }),
  page: varchar('page', { length: 300 }),
  lang: varchar('lang', { length: 2 }),
  viewport: varchar('viewport', { length: 20 }),
  user_agent: varchar('user_agent', { length: 300 }),
  ip_hash: varchar('ip_hash', { length: 64 }),
}, (t) => [
  index('site_feedback_created_idx').on(t.created_at),
  index('site_feedback_ip_idx').on(t.ip_hash, t.created_at),
]);

export const TABLES = { student: students, teamlead: teamLeads, ngo: ngos, mentor: mentors };
