import {
  pgTable,
  customType,
  text,
  integer,
  uuid,
  boolean,
  timestamp,
  jsonb,
} from "drizzle-orm/pg-core";

export const users = pgTable("users", {
  id: text("id").primaryKey(),
  handle: text("handle").notNull().unique(),
  displayName: text("display_name").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const streams = pgTable("streams", {
  id: text("id").primaryKey(),
  userId: text("user_id")
    .notNull()
    .references(() => users.id),
  slug: text("slug").notNull().unique(),
  title: text("title").notNull(),
  live: boolean("live").notNull().default(false),
  stack: jsonb("stack").$type<string[]>().notNull().default([]),
  livekitRoom: text("livekit_room").notNull(),
  startedAt: timestamp("started_at", { withTimezone: true }),
  lastCaptureAt: timestamp("last_capture_at", { withTimezone: true }),
  publisherSession: uuid("publisher_session"),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const vodChapters = pgTable("vod_chapters", {
  id: text("id").primaryKey(),
  streamId: text("stream_id")
    .notNull()
    .references(() => streams.id),
  kind: text("kind", {
    enum: ["prompt_submitted", "build_succeeded"],
  }).notNull(),
  label: text("label").notNull(),
  offsetSeconds: integer("offset_seconds").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

const bytea = customType<{ data: Buffer }>({ dataType: () => "bytea" });
export const roomAccess = pgTable("room_access", {
  slug: text("slug").primaryKey(),
  codeHash: bytea("code_hash"),
});
