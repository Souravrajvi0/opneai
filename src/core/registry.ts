import type { AIRequest, Rule, RuleOptions } from '../types/index.js';
import { matches } from './matcher.js';
export class Registry {
  private rules: Rule[] = [];
  private next = 0;
  add(options: RuleOptions): Rule {
    const order = this.next++;
    const rule: Rule = {
      id: options.id ?? `rule_${order + 1}`,
      match: options.match ?? {},
      response: options.response,
      priority: options.priority ?? 0,
      remaining: options.times ?? Infinity,
      order,
    };
    if (!(rule.remaining > 0) || !Number.isFinite(rule.priority))
      throw new Error('Invalid rule times or priority');
    this.rules.push(rule);
    return rule;
  }
  take(request: AIRequest): Rule | undefined {
    const rule = [...this.rules]
      .sort((a, b) => b.priority - a.priority || a.order - b.order)
      .find((r) => r.remaining > 0 && matches(request, r.match));
    if (rule) rule.remaining--;
    return rule;
  }
  clear(): void {
    this.rules = [];
    this.next = 0;
  }
}
