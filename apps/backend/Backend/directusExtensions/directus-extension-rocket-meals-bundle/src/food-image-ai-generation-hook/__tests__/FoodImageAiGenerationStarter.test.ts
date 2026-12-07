import { describe, expect, it, jest } from '@jest/globals';
import { FOOD_IMAGE_AI_GENERATION_WORKFLOW_ID, FoodImageAiGenerationStarter } from '../FoodImageAiGenerationStarter';
import { WorkflowRunContext } from '../../helpers/WorkflowRunContext';
import { WORKFLOW_RUN_STATE } from '../../helpers/itemServiceHelpers/WorkflowsRunEnum';

function createContext(options: { enabled: boolean | undefined; runningRuns: number; createFails?: boolean }) {
  const createOne = jest.fn(async () => {
    if (options.createFails) {
      throw new Error('boom');
    }
    return 'run-id';
  });
  const logs: string[] = [];
  const context = {
    myDatabaseHelper: {
      getWorkflowsHelper: () => ({
        readOne: async () => (options.enabled === undefined ? undefined : { id: FOOD_IMAGE_AI_GENERATION_WORKFLOW_ID, enabled: options.enabled }),
      }),
      getWorkflowsRunsHelper: () => ({
        findItems: async () => Array.from({ length: options.runningRuns }, (_, index) => ({ id: 'running-' + index })),
        createOne,
      }),
    },
    logger: {
      appendLog: async (log: string) => {
        logs.push(log);
      },
    },
  } as unknown as WorkflowRunContext;
  return { context, createOne, logs };
}

describe('FoodImageAiGenerationStarter', () => {
  it('starts a run of the AI image workflow after a new menu', async () => {
    const { context, createOne } = createContext({ enabled: true, runningRuns: 0 });
    await expect(FoodImageAiGenerationStarter.startAfterFoodImport(context)).resolves.toBe('started');
    expect(createOne).toHaveBeenCalledWith({ workflow: FOOD_IMAGE_AI_GENERATION_WORKFLOW_ID, state: WORKFLOW_RUN_STATE.RUNNING });
  });

  it('does not start when the workflow is switched off or missing', async () => {
    const disabled = createContext({ enabled: false, runningRuns: 0 });
    await expect(FoodImageAiGenerationStarter.startAfterFoodImport(disabled.context)).resolves.toBe('workflow-disabled');
    expect(disabled.createOne).not.toHaveBeenCalled();

    const missing = createContext({ enabled: undefined, runningRuns: 0 });
    await expect(FoodImageAiGenerationStarter.startAfterFoodImport(missing.context)).resolves.toBe('workflow-disabled');
    expect(missing.createOne).not.toHaveBeenCalled();
  });

  it('does not start a second run while one is running', async () => {
    const { context, createOne } = createContext({ enabled: true, runningRuns: 1 });
    await expect(FoodImageAiGenerationStarter.startAfterFoodImport(context)).resolves.toBe('already-running');
    expect(createOne).not.toHaveBeenCalled();
  });

  it('never throws into the food import', async () => {
    const { context, logs } = createContext({ enabled: true, runningRuns: 0, createFails: true });
    await expect(FoodImageAiGenerationStarter.startAfterFoodImport(context)).resolves.toBe('error');
    expect(logs.some(log => log.includes('boom'))).toBe(true);
  });
});
