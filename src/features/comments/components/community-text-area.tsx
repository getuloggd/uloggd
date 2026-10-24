"use client";

import type { ReactNode } from "react";
import {
  commentCharacterCount,
  limitCommentInput,
} from "@/features/comments/comments";

/**
 * A plain textarea with its label, error and counter, in the frame a comment
 * form's parent rule draws (the journey's day note, until it moves to the
 * compact field in phase 3 of docs/architecture/rich-text.md). Its own
 * module rather than one of the comment parts: those hold the compact field
 * and the comments' renderer, which the game page, where the journey's
 * editor is, would otherwise load with it.
 */
export function CommunityTextArea({
  id,
  label,
  value,
  maxLength,
  rows = 2,
  placeholder,
  className,
  action,
  start,
  countCodePoints = false,
  error,
  onChange,
}: {
  id: string;
  label: string;
  value: string;
  maxLength: number;
  rows?: number;
  placeholder: string;
  className?: string;
  action?: ReactNode;
  /** At the footer's start, before the counter: a comment's spoiler mark. */
  start?: ReactNode;
  countCodePoints?: boolean;
  error?: string;
  onChange: (value: string) => void;
}) {
  const characterCount = countCodePoints
    ? commentCharacterCount(value)
    : value.length;
  return (
    <div className={className}>
      <label htmlFor={id}>{label}</label>
      <textarea
        id={id}
        value={value}
        maxLength={countCodePoints ? undefined : maxLength}
        rows={rows}
        placeholder={placeholder}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : undefined}
        onChange={(event) =>
          onChange(
            countCodePoints
              ? limitCommentInput(event.target.value, maxLength)
              : event.target.value,
          )
        }
      />
      {error && (
        <p
          id={`${id}-error`}
          className="profile-comment-form-error"
          role="alert"
        >
          {error}
        </p>
      )}
      <footer className={start ? "flex-wrap gap-x-3 gap-y-2" : undefined}>
        {start}
        <small className={start ? "ml-auto" : undefined}>
          {characterCount}/{maxLength}
        </small>
        {action}
      </footer>
    </div>
  );
}
