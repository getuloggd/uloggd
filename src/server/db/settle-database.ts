/** Catch a database exception at an HTTP boundary, retaining only its public diagnostic contract. */
export async function settleDatabase<T>(
  work: Promise<T>,
): Promise<
  | { data: T; error: null }
  | { data: null; error: { code: string | null; message: string } }
> {
  try {
    return { data: await work, error: null };
  } catch (error) {
    const failure = error as { code?: string; message?: string };
    return {
      data: null,
      error: {
        code: failure.code ?? null,
        message: failure.message ?? "Database operation failed",
      },
    };
  }
}
