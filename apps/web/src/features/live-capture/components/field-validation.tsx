import type { DraftField, DraftIssue } from "@stats/domain";

export const controlClass = "block min-h-touch w-full rounded border border-gray-400 bg-white px-2";
export const actionClass =
  "min-h-touch min-w-touch rounded border border-gray-500 px-4 font-semibold";

/** Accessibility attributes and the message of a field's first issue, empty when it is valid. */
export const fieldValidation = (
  issues: readonly DraftIssue[],
  field: DraftField,
  formId: string,
  message: (issue: DraftIssue) => string,
) => {
  const issue = issues.find((entry) => entry.field === field);
  const id = `${formId}-${field}-error`;
  return issue === undefined
    ? {}
    : {
        attributes: { "aria-invalid": true, "aria-describedby": id },
        error: (
          <p id={id} role="alert" className="text-error">
            {message(issue)}
          </p>
        ),
      };
};
