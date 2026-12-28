/* أخطاء موحّدة: code ثابت للآلة + رسالة للإنسان. لا تحمل أسراراً أبداً. */
export class CoreError extends Error {
  constructor(code, message, extra = {}) { super(message || code); this.name = "CoreError"; this.code = code; Object.assign(this, extra); }
}
export const fail = (code, message, extra) => { throw new CoreError(code, message, extra); };
