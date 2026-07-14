export const assertionTypes = [
  "status",
  "json_path",
  "header",
  "response_time"
];

export function validateTestDefinition(test) {
  const errors = [];
  if (!test || typeof test !== "object") errors.push("Test definition must be an object.");
  if (!test?.name) errors.push("Test name is required.");
  if (!Array.isArray(test?.steps) || test.steps.length === 0) {
    errors.push("At least one test step is required.");
  }

  for (const [index, step] of (test?.steps || []).entries()) {
    if (!step.id) errors.push(`steps[${index}].id is required.`);
    if (!step.request?.method) errors.push(`steps[${index}].request.method is required.`);
    if (!step.request?.url) errors.push(`steps[${index}].request.url is required.`);
    for (const assertion of step.assertions || []) {
      if (!assertionTypes.includes(assertion.type)) {
        errors.push(`Unsupported assertion type: ${assertion.type}`);
      }
    }
  }

  return { valid: errors.length === 0, errors };
}

export const sampleTest = {
  id: "sample-get-todo",
  name: "Get sample todo",
  version: 1,
  environment: {
    baseUrl: "https://jsonplaceholder.typicode.com"
  },
  steps: [
    {
      id: "get_todo",
      name: "Get todo by ID",
      request: {
        method: "GET",
        url: "{{baseUrl}}/todos/1",
        headers: {
          Accept: "application/json"
        }
      },
      assertions: [
        { type: "status", operator: "equals", expected: 200 },
        { type: "json_path", path: "$.id", operator: "equals", expected: 1 },
        { type: "json_path", path: "$.title", operator: "exists" },
        { type: "response_time", operator: "less_than", expected: 3000 }
      ]
    }
  ]
};
