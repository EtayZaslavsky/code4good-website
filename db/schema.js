// Database schema (Drizzle ORM). One table per website form; every answer is a typed column.
// After changing this file: `npm run db:generate` (writes a SQL migration to drizzle/),
// review it, then `npm run db:migrate`.
import { sql } from 'drizzle-orm';
import { pgTable, pgEnum, bigint, varchar, text, boolean, smallint, timestamp, index, check } from 'drizzle-orm/pg-core';

export const studentTrack = pgEnum('student_track', ['CS-Entrepreneurship', 'CS-Cognition', 'CS-Single']);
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
const grade = (col) => smallint(col);
const gradeCheck = (t, col) => check(`${col}_range`, sql`${t[col]} between 0 and 100`);

export const students = pgTable('student_registrations', {
  ...common(),
  email: varchar('email', { length: 254 }).notNull(),
  track: studentTrack('track').notNull(),
  year: smallint('year').notNull(),
  industry_exp: boolean('industry_exp').notNull(),
  industry_roles: varchar('industry_roles', { length: 3000 }),
  side_project: boolean('side_project'),
  project_details: varchar('project_details', { length: 3000 }),
  grade_intro: grade('grade_intro'),
  grade_ds: grade('grade_ds'),
  grade_c: grade('grade_c'),
  grade_adv: grade('grade_adv'),
  grade_algo: grade('grade_algo'),
  extra_skills: varchar('extra_skills', { length: 3000 }),
  leadership_exp: boolean('leadership_exp').notNull(),
  leadership_details: varchar('leadership_details', { length: 3000 }),
  tech_lead: boolean('tech_lead').notNull(),
  tech_lead_why: varchar('tech_lead_why', { length: 3000 }),
  product_lead: boolean('product_lead').notNull(),
  product_lead_why: varchar('product_lead_why', { length: 3000 }),
  task_preferences: varchar('task_preferences', { length: 3000 }).notNull(),
  motivation: varchar('motivation', { length: 3000 }).notNull(),
  one_liner: varchar('one_liner', { length: 300 }).notNull(),
  links: varchar('links', { length: 500 }).notNull(),
  anything_else: varchar('anything_else', { length: 3000 }),
  ...meta(),
}, (t) => [
  check('year_range', sql`${t.year} between 1 and 4`),
  ...['grade_intro', 'grade_ds', 'grade_c', 'grade_adv', 'grade_algo'].map((c) => gradeCheck(t, c)),
  check('links_http', sql`${t.links} ~* '^https?://'`),
  index('student_registrations_created_idx').on(t.created_at),
  index('student_registrations_ip_idx').on(t.ip_hash, t.created_at),
]);

export const teamLeads = pgTable('teamlead_registrations', {
  ...common(),
  email: varchar('email', { length: 254 }),
  program: varchar('program', { length: 200 }),
  experience: varchar('experience', { length: 3000 }),
  links: varchar('links', { length: 500 }),
  ...meta(),
}, (t) => [index('teamlead_registrations_ip_idx').on(t.ip_hash, t.created_at)]);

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
  expertise: varchar('expertise', { length: 300 }),
  availability: mentorAvailability('availability'),
  links: varchar('links', { length: 500 }),
  ...meta(),
}, (t) => [index('mentor_registrations_ip_idx').on(t.ip_hash, t.created_at)]);

export const TABLES = { student: students, teamlead: teamLeads, ngo: ngos, mentor: mentors };
