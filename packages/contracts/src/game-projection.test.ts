import { describe, expect, it } from "vitest";
import { gameProjectionJsonSchema } from "./game-projection";

describe("gameProjectionJsonSchema", () => {
  it("is plain JSON data without a $schema key", () => {
    const schema = gameProjectionJsonSchema();

    expect(JSON.parse(JSON.stringify(schema))).toStrictEqual(schema);
    expect(schema).not.toHaveProperty("$schema");
  });

  it("requires every part of the engine output, and nothing else", () => {
    expect(gameProjectionJsonSchema()).toMatchObject({
      type: "object",
      required: ["versions", "situation", "plays", "teamStats", "playerStats", "issues"],
      additionalProperties: false,
    });
  });

  it("describes the engine issue codes", () => {
    expect(gameProjectionJsonSchema()).toMatchObject({
      properties: {
        issues: {
          type: "array",
          items: {
            properties: {
              code: {
                enum: [
                  "unresolved_identity",
                  "missing_details",
                  "unsupported_consequence",
                  "inconsistent_consequence",
                ],
              },
            },
          },
        },
      },
    });
  });
});
