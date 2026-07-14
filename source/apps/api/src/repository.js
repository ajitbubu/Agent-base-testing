import { nanoid } from "nanoid";
import { sampleTest } from "@aqp/test-schema";

const projects = [
  {
    id: "project-demo",
    name: "Demo API Project",
    description: "Starter project for the API Quality Platform."
  }
];

const tests = [{ ...sampleTest, projectId: "project-demo" }];
const runs = [];

export const repository = {
  listProjects: () => projects,
  getProject: (id) => projects.find((item) => item.id === id),
  listTests: (projectId) => tests.filter((item) => item.projectId === projectId),
  getTest: (id) => tests.find((item) => item.id === id),
  saveTest: (test) => {
    const record = { ...test, id: test.id || nanoid(), updatedAt: new Date().toISOString() };
    const index = tests.findIndex((item) => item.id === record.id);
    if (index >= 0) tests[index] = record;
    else tests.push(record);
    return record;
  },
  addRun: (run) => {
    const record = { ...run, id: nanoid(), createdAt: new Date().toISOString() };
    runs.unshift(record);
    return record;
  },
  listRuns: (projectId) => runs.filter((item) => item.projectId === projectId)
};
