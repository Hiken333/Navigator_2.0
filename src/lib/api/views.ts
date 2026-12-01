import type { models } from "as2mca-api";
import { client } from "./client";
import { mapApiError } from "./errors";

export const VIEW_ROWS_LIMIT = 1000;
export const VIEW_HINT = "FIRST_ROWS(1)";

export type ViewDataQuery = {
  rowsLimit?: number;
  objectIdFilter?: string;
  extraFilter?: string;
  additionalFilterBindClause?: string;
  userFilter?: models.UserFilter;
};

export async function classViewsGet(sessionId: string, classId: string) {
  try {
    return await client.classViewsGet(sessionId, classId);
  } catch (error) {
    throw new Error(mapApiError(error, "Не удалось загрузить представления"), { cause: error });
  }
}

export async function viewRowsGet(
  sessionId: string,
  classId: string,
  view: models.View,
  query?: ViewDataQuery,
): Promise<models.RowItem[][]> {
  try {
    return await client.viewDataGetCancelable(sessionId, {
      viewShortName: view.shortName,
      classId,
      rowsLimit: query?.rowsLimit ?? VIEW_ROWS_LIMIT,
      allowTimestampMilliseconds: true,
      hint: VIEW_HINT,
      objectIdFilter: query?.objectIdFilter,
      extraFilter: query?.extraFilter,
      additionalFilterBindClause: query?.additionalFilterBindClause,
      userFilter: query?.userFilter,
    });
  } catch (error) {
    throw new Error(mapApiError(error, "Не удалось загрузить данные представления"), {
      cause: error,
    });
  }
}

export async function viewGridGet(
  sessionId: string,
  classId: string,
  view: models.View,
  query?: ViewDataQuery,
): Promise<{ columns: models.Column[]; rows: models.RowItem[][] }> {
  const [columnsResult, rowsResult] = await Promise.allSettled([
    client.viewColumnsGet(sessionId, view.id),
    viewRowsGet(sessionId, classId, view, query),
  ]);

  if (columnsResult.status === "rejected" && rowsResult.status === "rejected") {
    throw new Error(
      mapApiError(columnsResult.reason, "Не удалось загрузить данные представления"),
      {
        cause: columnsResult.reason,
      },
    );
  }

  return {
    columns: columnsResult.status === "fulfilled" ? columnsResult.value : [],
    rows: rowsResult.status === "fulfilled" ? rowsResult.value : [],
  };
}
