import type { Config } from "jest";

const config: Config = {
  preset: "ts-jest",
  testEnvironment: "node",
  // Next keeps JSX as is for its own compiler; tests that render a component need it compiled.
  transform: { "^.+\\.tsx?$": ["ts-jest", { tsconfig: "<rootDir>/tsconfig.jest.json" }] },
  moduleNameMapper: {
    "^@/(.*)$": "<rootDir>/src/$1",
    "^@turf/turf$": "<rootDir>/node_modules/@turf/turf/dist/cjs/index.cjs",
  },
  testMatch: ["<rootDir>/tests/unit/**/*.test.ts"],
};

export default config;
