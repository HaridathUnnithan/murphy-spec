export const MARKER_DETECTIVE = '<!-- murphy-spec:details -->';
export const MARKER_CASEFILE = '<!-- murphy-spec:case -->';

export function createComments() {
  return {
    unverified(issue, { hypotheses, runs }) {
      const hypothesesText = hypotheses && hypotheses.length > 0
        ? `\n**Hypotheses checked:**\n${hypotheses.map(h => `- ${h}`).join('\n')}\n`
        : '';
      
      const text = `I tried to reproduce this issue by running the reproduction test ${runs} times, but it passed every time, so the bug could not be reproduced.${hypothesesText}
Please add the exact steps, the input, the expected and the actual result.`;

      return { marker: MARKER_DETECTIVE, text };
    },

    caseFile(issue, caseFile) {
      const runs = caseFile.runs ?? 5;
      const failures = caseFile.failures ?? runs;
      const timelineLines = (caseFile.timeline || []).map(s => `${s.step}. ${s.what} (\`${s.evidence}\`)`).join('\n');
      const hypothesesText = caseFile.hypotheses && caseFile.hypotheses.length > 0
        ? `\n**Hypotheses checked:**\n${caseFile.hypotheses.map(h => `- ${h}`).join('\n')}\n`
        : '';

      const verdictPart = `This issue was reproduced with verdict **${caseFile.verdict || 'confirmed'}**, failing ${failures} of ${runs} runs.`;
      const text = `${verdictPart}
${hypothesesText}
**Timeline:**
${timelineLines}

**Reproduction test:** \`${caseFile.repro_test}\``;

      return { marker: MARKER_CASEFILE, text };
    }
  };
}
