import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { makeRun } from "../../../lib/testFixtures";
import { RunsTable } from "./RunsTable";

afterEach(cleanup);

const notes = () => screen.queryByRole("list", { name: "ばらつきについての注意" });

describe("RunsTable のばらつきの注意", () => {
  it("warns that two runs are too few once every run has arrived", () => {
    render(<RunsTable runs={[makeRun("seed0", { acc: 0.6 }), makeRun("seed1", { acc: 0.62 })]} />);
    expect(notes()).toHaveTextContent("run が 2 つ");
  });

  it("stays quiet about the run count while some runs are still running", () => {
    render(<RunsTable runs={[makeRun("seed0", { acc: 0.6 }), makeRun("seed1", null)]} />);
    expect(notes()).toBeNull();
  });

  it("adds a difference row against the base and flags differences within noise", () => {
    render(
      <RunsTable
        runs={[makeRun("seed0", { acc: 0.57 }), makeRun("seed1", { acc: 0.6 }), makeRun("seed2", { acc: 0.585 })]}
        base={{ id: "0001", runs: [makeRun("seed0", { acc: 0.57 }), makeRun("seed1", { acc: 0.59 })] }}
      />,
    );
    expect(screen.getByRole("rowheader", { name: "0001 との差" })).toBeInTheDocument();
    expect(notes()).toHaveTextContent("acc：0001 との差 +0.005 は、seed のばらつき");
    expect(notes()).not.toHaveTextContent("run が");
  });
});
