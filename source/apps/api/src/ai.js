export class MockAiProvider {
  async generateTests({ operation }) {
    return {
      provider: "mock",
      warning: "Mock provider used. Review generated tests before execution.",
      tests: [
        {
          name: `${operation.method || "GET"} ${operation.path || "/resource"} - successful response`,
          rationale: "Validates the expected successful response and response-time baseline.",
          assertions: [
            { type: "status", operator: "equals", expected: 200 },
            { type: "response_time", operator: "less_than", expected: 3000 }
          ]
        },
        {
          name: `${operation.method || "GET"} ${operation.path || "/resource"} - unauthorized`,
          rationale: "Validates that missing or invalid credentials are rejected.",
          assertions: [
            { type: "status", operator: "equals", expected: 401 }
          ]
        }
      ]
    };
  }
}

export function getAiProvider() {
  // Add an OpenAI provider only after secure credential setup.
  return new MockAiProvider();
}
