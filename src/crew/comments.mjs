export const MARKER_DETECTIVE = '<!-- murphy-spec:details -->';

export function createComments() {
  return {
    unverified(issue, { hypotheses, runs }) {
      const hypothesesText = hypotheses && hypotheses.length > 0
        ? `\n**Hypotheses checked:**\n${hypotheses.map(h => `- ${h}`).join('\n')}\n`
        : '';
      
      const text = `I tried to reproduce this issue by running the reproduction test ${runs} times, but it passed every time, so the bug could not be reproduced.${hypothesesText}
Please add the exact steps, the input, the expected and the actual result.`;

      return { marker: MARKER_DETECTIVE, text };
    }
  };
}
