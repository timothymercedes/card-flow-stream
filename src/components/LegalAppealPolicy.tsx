/** Shared published wording for dispute appeals, so every legal page states the same rule. */
export function LegalAppealPolicy() {
  return (
    <ul>
      <li>After the first decision on a dispute, the buyer and the seller may <strong>each appeal up to three times</strong>, one level at a time.</li>
      <li><strong>Appeal 1</strong> is reviewed by an administrator who did not make the original decision.</li>
      <li><strong>Appeal 2</strong> is reviewed by a different administrator who handled neither the original decision nor Appeal 1.</li>
      <li><strong>Appeal 3</strong> is a final review by the platform owner. The Appeal 3 decision is final.</li>
      <li>The same person never reviews two levels of the same dispute, and nobody who is a party to the dispute may review it.</li>
      <li>An appeal must explain your reasons, and you must wait for the decision on one appeal before requesting the next.</li>
      <li>To request an appeal, contact Support at <a href="mailto:support@pullbidlive.com" className="text-primary underline">support@pullbidlive.com</a>.</li>
    </ul>
  );
}
