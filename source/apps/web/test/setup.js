import "@testing-library/jest-dom/vitest";
import { cleanup } from "@testing-library/react";
import { afterEach } from "vitest";

// RTL leaves mounted trees between tests otherwise, which cross-contaminates
// queries (two dashboards in the DOM → getByRole finds two headings).
afterEach(cleanup);
