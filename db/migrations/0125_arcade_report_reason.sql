-- A report reason for Arcade games: SCAM.
--
-- A game that phishes for a password, asks for a payment or tells the player
-- to paste a command into their system is reported as a scam, and the queue
-- ranks it high, right after the critical reasons (arcade.md 10.4; the
-- weight and the ARCADE_APP case kind arrive with 0128).
--
-- This file holds only the new value. As in 0116, a value added to an enum
-- cannot be used in the transaction that adds it, and the runner commits each
-- file on its own, so every later file can use it; SQL that must run beside
-- the addition compares text instead.
--
-- The build running before this one keeps working. Its reports route offers
-- and accepts only the reasons it lists itself, so no SCAM report exists until
-- the build that offers it ships; the moderation readers accept any value of
-- the enum as a filter, which now includes one nobody has used yet.
--
-- Safe to run twice: IF NOT EXISTS. Forward only.

ALTER TYPE public."ReportReason" ADD VALUE IF NOT EXISTS 'SCAM';
