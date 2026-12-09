/* Nebulock obfuscation engine — plain JS, no build step.
 * Relies on window.Babel (from vendor/babel.min.js, i.e. @babel/standalone)
 * for parsing, scope-aware traversal, and code generation.
 */
(function (global) {
  'use strict';

  var B = global.Babel;
  var parse = B.packages.parser.parse;
  var traverse = B.packages.traverse.default;
  var generate = B.packages.generator.default;
  var t = B.packages.types;

  // ---------------------------------------------------------------------
  // Name generator: short, collision-free, hex-style identifiers.
  // ---------------------------------------------------------------------
  function createNameGenerator(reserved) {
    reserved = reserved || new Set();
    var counter = 0;
    function toName(n) {
      return '_0x' + n.toString(36);
    }
    return function next() {
      var name;
      do {
        counter += 1;
        name = toName(counter);
      } while (reserved.has(name));
      reserved.add(name);
      return name;
    };
  }

  function randomInt(min, max) {
    return Math.floor(Math.random() * (max - min + 1)) + min;
  }

  // ---------------------------------------------------------------------
  // Pass: scope-aware identifier renaming
  // ---------------------------------------------------------------------
  var RESERVED_NAMES = new Set([
    'this', 'arguments', 'super', 'exports', 'module', 'require',
    'window', 'document', 'console', 'global', 'globalThis', 'process',
    'undefined', 'NaN', 'Infinity',
  ]);

  function shouldSkipBinding(name, binding) {
    if (!binding) return true;
    if (RESERVED_NAMES.has(name)) return true;
    if (binding.kind === 'module') return true;
    var parent = binding.path.parentPath;
    if (
      parent &&
      (parent.isExportNamedDeclaration() ||
        parent.isExportDefaultDeclaration() ||
        parent.isExportSpecifier())
    ) {
      return true;
    }
    if (binding.path.isExportSpecifier() || binding.path.isExportDefaultDeclaration()) {
      return true;
    }
    return false;
  }

  function renameIdentifiers(ast) {
    var used = new Set(RESERVED_NAMES);
    var genName = createNameGenerator(used);

    traverse(ast, {
      Scopable: function (path) {
        var bindings = path.scope.bindings;
        Object.keys(bindings).forEach(function (name) {
          var binding = bindings[name];
          if (shouldSkipBinding(name, binding)) return;
          // A class declaration/expression registers its name in two
          // places: the enclosing scope, and the class's own self-reference
          // scope. Both point at the same identifier node, so once the
          // first pass renames it, the second would see the *new* name
          // (possibly under a stale dictionary key) and rename it again,
          // leaving external references pointing at a stale name. Checking
          // the binding's *live* identifier name (not just the dict key)
          // against our own generated names avoids that double-rename.
          var liveName = binding.identifier && binding.identifier.name;
          if (liveName && used.has(liveName)) return;
          var newName = genName();
          try {
            path.scope.rename(name, newName);
          } catch (e) {
            // Skip rather than risk breaking the program on an edge case.
          }
        });
      },
    });

    // Babel's scope.rename does not always flip `shorthand` off when a
    // destructured/object-literal shorthand property's bound name changes.
    traverse(ast, {
      ObjectProperty: function (path) {
        var node = path.node;
        if (
          node.shorthand &&
          t.isIdentifier(node.key) &&
          t.isIdentifier(node.value) &&
          node.key.name !== node.value.name
        ) {
          node.shorthand = false;
        }
      },
    });
  }

  // ---------------------------------------------------------------------
  // Pass: string transformation (escape / array / array-rotate+cipher)
  // ---------------------------------------------------------------------
  function toHexEscaped(value) {
    var out = '"';
    for (var i = 0; i < value.length; i++) {
      var ch = value[i];
      var code = value.charCodeAt(i);
      if (ch === '"') out += '\\"';
      else if (ch === '\\') out += '\\\\';
      else if (ch === '\n') out += '\\n';
      else if (ch === '\r') out += '\\r';
      else if (code < 0x100) out += '\\x' + code.toString(16).padStart(2, '0');
      else out += '\\u' + code.toString(16).padStart(4, '0');
    }
    return out + '"';
  }

  function xorCipher(value, key) {
    var out = '';
    for (var i = 0; i < value.length; i++) {
      out += String.fromCharCode(value.charCodeAt(i) ^ key);
    }
    return out;
  }

  function isEligibleStringLiteral(path) {
    var node = path.node;
    if (node.value.length === 0) return false;
    var parent = path.parent;
    if (t.isDirective(parent)) return false;
    if (t.isImportDeclaration(parent) || t.isExportAllDeclaration(parent)) return false;
    if (t.isExportNamedDeclaration(parent) && parent.source === node) return false;
    if (t.isJSXAttribute(parent)) return false;
    return true;
  }

  function transformStrings(ast, mode) {
    if (mode === 'none') return;

    if (mode === 'escape') {
      traverse(ast, {
        StringLiteral: function (path) {
          if (!isEligibleStringLiteral(path)) return;
          var raw = toHexEscaped(path.node.value);
          path.node.extra = { raw: raw, rawValue: path.node.value };
        },
      });
      return;
    }

    var used = new Set();
    traverse(ast, { Identifier: function (p) { used.add(p.node.name); } });
    var genName = createNameGenerator(used);

    var arrayName = genName();
    var decodeName = genName();
    var literals = [];
    var indexByValue = new Map();

    traverse(ast, {
      StringLiteral: function (path) {
        if (!isEligibleStringLiteral(path)) return;
        var value = path.node.value;
        var index = indexByValue.get(value);
        if (index === undefined) {
          index = literals.length;
          literals.push(value);
          indexByValue.set(value, index);
        }
        if (mode === 'array') {
          path.replaceWith(t.memberExpression(t.identifier(arrayName), t.numericLiteral(index), true));
        } else {
          path.replaceWith(t.callExpression(t.identifier(decodeName), [t.numericLiteral(index)]));
        }
        path.skip();
      },
    });

    if (literals.length === 0) return;

    if (mode === 'array') {
      var arrayDecl = t.variableDeclaration('var', [
        t.variableDeclarator(t.identifier(arrayName), t.arrayExpression(literals.map(function (s) { return t.stringLiteral(s); }))),
      ]);
      ast.program.body.unshift(arrayDecl);
      return;
    }

    // array-rotate: XOR cipher layer + runtime rotation the decoder compensates for.
    var key = randomInt(1, 250);
    var offset = randomInt(1, Math.max(1, literals.length - 1));
    var ciphered = literals.map(function (s) { return xorCipher(s, key); });

    var arrDecl = t.variableDeclaration('var', [
      t.variableDeclarator(t.identifier(arrayName), t.arrayExpression(ciphered.map(function (s) { return t.stringLiteral(s); }))),
    ]);

    var rotatorParamArr = t.identifier('a');
    var rotatorParamCnt = t.identifier('c');
    var rotatorFn = t.expressionStatement(
      t.callExpression(
        t.functionExpression(
          null,
          [rotatorParamArr, rotatorParamCnt],
          t.blockStatement([
            t.whileStatement(
              t.updateExpression('--', rotatorParamCnt, false),
              t.expressionStatement(
                t.callExpression(t.memberExpression(rotatorParamArr, t.identifier('push')), [
                  t.callExpression(t.memberExpression(rotatorParamArr, t.identifier('shift')), []),
                ])
              )
            ),
          ])
        ),
        [t.identifier(arrayName), t.numericLiteral(offset)]
      )
    );

    var idxParam = t.identifier('i');
    var sVar = t.identifier('s');
    var outVar = t.identifier('o');
    var iterVar = t.identifier('n');
    var len = literals.length;

    var decodeFn = t.functionDeclaration(
      t.identifier(decodeName),
      [idxParam],
      t.blockStatement([
        t.expressionStatement(
          t.assignmentExpression(
            '=',
            idxParam,
            t.binaryExpression(
              '%',
              t.binaryExpression(
                '+',
                t.binaryExpression('%', t.binaryExpression('-', idxParam, t.numericLiteral(offset)), t.numericLiteral(len)),
                t.numericLiteral(len)
              ),
              t.numericLiteral(len)
            )
          )
        ),
        t.variableDeclaration('var', [t.variableDeclarator(sVar, t.memberExpression(t.identifier(arrayName), idxParam, true))]),
        t.variableDeclaration('var', [t.variableDeclarator(outVar, t.stringLiteral(''))]),
        t.forStatement(
          t.variableDeclaration('var', [t.variableDeclarator(iterVar, t.numericLiteral(0))]),
          t.binaryExpression('<', iterVar, t.memberExpression(sVar, t.identifier('length'))),
          t.updateExpression('++', iterVar, false),
          t.expressionStatement(
            t.assignmentExpression(
              '+=',
              outVar,
              t.callExpression(t.memberExpression(t.identifier('String'), t.identifier('fromCharCode')), [
                t.binaryExpression('^', t.callExpression(t.memberExpression(sVar, t.identifier('charCodeAt')), [iterVar]), t.numericLiteral(key)),
              ])
            )
          )
        ),
        t.returnStatement(outVar),
      ])
    );

    ast.program.body.unshift(decodeFn);
    ast.program.body.unshift(rotatorFn);
    ast.program.body.unshift(arrDecl);
  }

  // ---------------------------------------------------------------------
  // Pass: dead-code injection (opaque, always-false branches)
  // ---------------------------------------------------------------------
  function buildFalseCondition() {
    var variants = [
      function () { return t.binaryExpression('===', t.numericLiteral(1), t.numericLiteral(2)); },
      function () { return t.unaryExpression('!', t.arrayExpression([])); },
      function () {
        return t.binaryExpression(
          '===',
          t.binaryExpression('instanceof', t.arrayExpression([]), t.identifier('Array')),
          t.booleanLiteral(false)
        );
      },
      function () { return t.binaryExpression('>', t.numericLiteral(0), t.numericLiteral(1)); },
      function () { return t.unaryExpression('!', t.stringLiteral('x')); },
    ];
    return variants[randomInt(0, variants.length - 1)]();
  }

  function injectDeadCode(ast, intensity) {
    var used = new Set();
    traverse(ast, { Identifier: function (p) { used.add(p.node.name); } });
    var genName = createNameGenerator(used);
    var probability = Math.min(0.15 * intensity, 0.6);

    traverse(ast, {
      BlockStatement: function (path) {
        if (Math.random() > probability) return;
        var junkName = genName();
        var deadStatement = t.ifStatement(
          buildFalseCondition(),
          t.blockStatement([
            t.variableDeclaration('var', [t.variableDeclarator(t.identifier(junkName), t.numericLiteral(randomInt(0, 9999)))]),
            t.expressionStatement(t.binaryExpression('+', t.identifier(junkName), t.numericLiteral(1))),
          ])
        );
        var index = randomInt(0, path.node.body.length);
        path.node.body.splice(index, 0, deadStatement);
      },
    });
  }

  // ---------------------------------------------------------------------
  // Pass: control-flow flattening (safe subset: straight-line blocks only)
  // ---------------------------------------------------------------------
  function isFlattenable(stmt) {
    return t.isExpressionStatement(stmt) || t.isVariableDeclaration(stmt) || t.isReturnStatement(stmt);
  }

  function shuffledIndices(n) {
    var arr = [];
    for (var i = 0; i < n; i++) arr.push(i);
    for (var i = arr.length - 1; i > 0; i--) {
      var j = randomInt(0, i);
      var tmp = arr[i];
      arr[i] = arr[j];
      arr[j] = tmp;
    }
    return arr;
  }

  function flattenControlFlow(ast, maxDepth) {
    maxDepth = maxDepth || 1;
    var used = new Set();
    traverse(ast, { Identifier: function (p) { used.add(p.node.name); } });
    var genName = createNameGenerator(used);

    var appliedCount = 0;
    var maxApplications = maxDepth * 6;

    traverse(ast, {
      BlockStatement: function (path) {
        if (appliedCount >= maxApplications) return;
        var body = path.node.body;
        if (body.length < 4) return;
        if (!body.every(isFlattenable)) return;

        var stateVar = genName();
        var loopLabel = genName().replace('_0x', '_lb');
        var n = body.length;

        var order = shuffledIndices(n);
        var caseLabelFor = new Map();
        order.forEach(function (originalIndex, labelSlot) { caseLabelFor.set(originalIndex, labelSlot); });

        var cases = order.map(function (originalIndex) {
          var originalStmt = body[originalIndex];
          var isLast = originalIndex === n - 1;
          // `let`/`const` are block-scoped, and the switch lives inside a
          // `while (true)` loop: each iteration re-enters that block and
          // resets lexical bindings to the temporal dead zone. `var` is
          // hoisted once to the function scope, so it survives iterations;
          // every name is already unique thanks to the renaming pass.
          var stmt =
            t.isVariableDeclaration(originalStmt) && originalStmt.kind !== 'var'
              ? t.variableDeclaration('var', originalStmt.declarations)
              : originalStmt;
          var consequent = [stmt];
          if (!t.isReturnStatement(stmt)) {
            if (!isLast) {
              consequent.push(
                t.expressionStatement(
                  t.assignmentExpression('=', t.identifier(stateVar), t.numericLiteral(caseLabelFor.get(originalIndex + 1)))
                )
              );
              consequent.push(t.continueStatement());
            } else {
              consequent.push(t.breakStatement(t.identifier(loopLabel)));
            }
          }
          return t.switchCase(t.numericLiteral(caseLabelFor.get(originalIndex)), consequent);
        });

        var flattened = [
          t.variableDeclaration('var', [t.variableDeclarator(t.identifier(stateVar), t.numericLiteral(caseLabelFor.get(0)))]),
          t.labeledStatement(
            t.identifier(loopLabel),
            t.whileStatement(t.booleanLiteral(true), t.switchStatement(t.identifier(stateVar), cases))
          ),
        ];

        path.node.body = flattened;
        appliedCount += 1;
        path.skip();
      },
    });
  }

  // ---------------------------------------------------------------------
  // Level presets & orchestration
  // ---------------------------------------------------------------------
  var LEVEL_LABELS = { simple: 'Simple', difficult: 'Difficult', intense: 'Intense', nouns: 'Nouns' };
  var LEVEL_ORDER = ['simple', 'difficult', 'intense', 'nouns'];

  var LEVEL_PRESETS = {
    simple: {
      renameIdentifiers: true,
      stringTransform: 'escape',
      controlFlowFlattening: false,
      controlFlowDepth: 0,
      deadCodeInjection: false,
      deadCodeIntensity: 0,
      compact: true,
    },
    difficult: {
      renameIdentifiers: true,
      stringTransform: 'array',
      controlFlowFlattening: false,
      controlFlowDepth: 0,
      deadCodeInjection: true,
      deadCodeIntensity: 1,
      compact: true,
    },
    intense: {
      renameIdentifiers: true,
      stringTransform: 'array-rotate',
      controlFlowFlattening: true,
      controlFlowDepth: 1,
      deadCodeInjection: true,
      deadCodeIntensity: 2,
      compact: true,
    },
    nouns: {
      renameIdentifiers: true,
      stringTransform: 'array-rotate',
      controlFlowFlattening: true,
      controlFlowDepth: 2,
      deadCodeInjection: true,
      deadCodeIntensity: 3,
      compact: true,
    },
  };

  function ObfuscationError(message) {
    this.name = 'ObfuscationError';
    this.message = message;
    this.stack = new Error().stack;
  }
  ObfuscationError.prototype = Object.create(Error.prototype);

  function byteSize(str) {
    return new Blob([str]).size;
  }

  function obfuscate(source, options) {
    if (!source || !source.trim()) {
      throw new ObfuscationError('There is no code to obfuscate.');
    }

    var ast;
    try {
      ast = parse(source, {
        sourceType: 'unambiguous',
        allowReturnOutsideFunction: true,
        plugins: [
          'jsx', 'classProperties', 'classPrivateProperties', 'classPrivateMethods',
          'topLevelAwait', 'optionalChaining', 'nullishCoalescingOperator',
        ],
      });
    } catch (err) {
      throw new ObfuscationError('Could not parse this as JavaScript: ' + (err && err.message ? err.message : 'unknown syntax error'));
    }

    try {
      if (options.renameIdentifiers) renameIdentifiers(ast);
      if (options.stringTransform !== 'none') transformStrings(ast, options.stringTransform);
      if (options.controlFlowFlattening) flattenControlFlow(ast, options.controlFlowDepth || 1);
      if (options.deadCodeInjection) injectDeadCode(ast, options.deadCodeIntensity || 1);
    } catch (err) {
      throw new ObfuscationError('Obfuscation failed while transforming the code: ' + (err && err.message ? err.message : err));
    }

    var output;
    try {
      output = generate(ast, { compact: options.compact, minified: false, comments: false, concise: options.compact }, source);
    } catch (err) {
      throw new ObfuscationError('Could not generate output code: ' + (err && err.message ? err.message : err));
    }

    return {
      code: output.code,
      originalSize: byteSize(source),
      outputSize: byteSize(output.code),
    };
  }

  function validateSyntax(source) {
    try {
      parse(source, { sourceType: 'unambiguous', allowReturnOutsideFunction: true, plugins: ['jsx'] });
      return { valid: true };
    } catch (err) {
      return { valid: false, message: err && err.message ? err.message : 'Unknown syntax error' };
    }
  }

  global.NebulockEngine = {
    obfuscate: obfuscate,
    validateSyntax: validateSyntax,
    LEVEL_PRESETS: LEVEL_PRESETS,
    LEVEL_LABELS: LEVEL_LABELS,
    LEVEL_ORDER: LEVEL_ORDER,
    ObfuscationError: ObfuscationError,
  };
})(window);
