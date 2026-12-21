import { Schema } from "effect"

export const IssueFilter = Schema.Literals(["open", "closed"])
export type IssueFilter = typeof IssueFilter.Type

export const IssueRow = Schema.Struct({
  id: Schema.Number,
  title: Schema.String,
  assignee: Schema.NullOr(Schema.String)
})
export type IssueRow = typeof IssueRow.Type

export const IssueDetail = Schema.Struct({
  id: Schema.Number,
  title: Schema.String,
  body: Schema.String
})
export type IssueDetail = typeof IssueDetail.Type

export const Comment = Schema.Struct({
  author: Schema.String,
  text: Schema.String
})
export type Comment = typeof Comment.Type
