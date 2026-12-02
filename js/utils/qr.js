/**
 * TurfGrid Pure-JS ISO/IEC 18004 QR Code Generator (Zero External Dependencies)
 * Supports Versions 1-6 (21x21 up to 41x41), Error Correction Level L, Byte Mode,
 * GF(256) Reed-Solomon ECC, multi-block interleaving, and 8-mask penalty selection.
 */
(function (root) {
  'use strict';

  var TurfGrid = (root.TurfGrid = root.TurfGrid || {});

  // GF(256) lookup tables using primitive polynomial 0x11D (x^8 + x^4 + x^3 + x^2 + 1)
  var GF_EXP = new Uint8Array(512);
  var GF_LOG = new Uint8Array(256);
  (function initGalois() {
    var val = 1;
    for (var i = 0; i < 255; i += 1) {
      GF_EXP[i] = val;
      GF_LOG[val] = i;
      val <<= 1;
      if (val & 0x100) {
        val ^= 0x11d;
      }
    }
    for (var j = 255; j < 512; j += 1) {
      GF_EXP[j] = GF_EXP[j - 255];
    }
  })();

  function gfMul(a, b) {
    if (a === 0 || b === 0) return 0;
    return GF_EXP[GF_LOG[a] + GF_LOG[b]];
  }

  function rsGeneratorPoly(ecLen) {
    var poly = [1];
    for (var i = 0; i < ecLen; i += 1) {
      var next = new Array(poly.length + 1).fill(0);
      var factor = GF_EXP[i];
      for (var j = 0; j < poly.length; j += 1) {
        next[j] ^= poly[j];
        next[j + 1] ^= gfMul(poly[j], factor);
      }
      poly = next;
    }
    return poly;
  }

  function rsComputeEc(dataBytes, ecLen) {
    var gen = rsGeneratorPoly(ecLen);
    var msg = new Array(dataBytes.length + ecLen).fill(0);
    for (var i = 0; i < dataBytes.length; i += 1) {
      msg[i] = dataBytes[i];
    }
    for (var j = 0; j < dataBytes.length; j += 1) {
      var coef = msg[j];
      if (coef !== 0) {
        for (var k = 1; k < gen.length; k += 1) {
          msg[j + k] ^= gfMul(gen[k], coef);
        }
      }
    }
    return msg.slice(dataBytes.length);
  }

  // Versions 1-6, Error Correction Level L specifications (ISO/IEC 18004 Table 7 & 9)
  var VERSION_SPECS = [
    null,
    { version: 1, size: 21, totalCodewords: 26, dataCodewords: 19, ecPerBlock: 7, blocks: [19], align: [] },
    { version: 2, size: 25, totalCodewords: 44, dataCodewords: 34, ecPerBlock: 10, blocks: [34], align: [6, 18] },
    { version: 3, size: 29, totalCodewords: 70, dataCodewords: 55, ecPerBlock: 15, blocks: [55], align: [6, 22] },
    { version: 4, size: 33, totalCodewords: 100, dataCodewords: 80, ecPerBlock: 20, blocks: [80], align: [6, 26] },
    { version: 5, size: 37, totalCodewords: 134, dataCodewords: 108, ecPerBlock: 26, blocks: [108], align: [6, 30] },
    { version: 6, size: 41, totalCodewords: 172, dataCodewords: 136, ecPerBlock: 18, blocks: [68, 68], align: [6, 34] }
  ];

  // Precomputed 15-bit BCH format info strings for ECC Level L (01) and masks 0..7 XOR 0x5412
  var FORMAT_BITS_L = [
    0x77c4, // mask 0
    0x72f3, // mask 1
    0x7daa, // mask 2
    0x789d, // mask 3
    0x662f, // mask 4
    0x6318, // mask 5
    0x6c41, // mask 6
    0x6976  // mask 7
  ];

  function toUtf8Bytes(str) {
    var text = String(str == null ? '' : str);
    if (typeof TextEncoder !== 'undefined') {
      return Array.prototype.slice.call(new TextEncoder().encode(text));
    }
    var out = [];
    for (var i = 0; i < text.length; i += 1) {
      var code = text.charCodeAt(i);
      if (code < 0x80) {
        out.push(code);
      } else if (code < 0x800) {
        out.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f));
      } else {
        out.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f));
      }
    }
    return out;
  }

  function selectVersion(byteLen) {
    for (var v = 1; v < VERSION_SPECS.length; v += 1) {
      // Byte mode uses 4-bit indicator + 8-bit char count for V1..V9 = 12 bits overhead
      if (12 + byteLen * 8 <= VERSION_SPECS[v].dataCodewords * 8) {
        return VERSION_SPECS[v];
      }
    }
    return null;
  }

  function encodeDataBits(bytes, spec) {
    var bits = [];
    function pushBits(value, width) {
      for (var i = width - 1; i >= 0; i -= 1) {
        bits.push((value >> i) & 1);
      }
    }

    // Mode 0100 (Byte), 8-bit length (V1..V6)
    pushBits(0x4, 4);
    pushBits(bytes.length, 8);
    for (var i = 0; i < bytes.length; i += 1) {
      pushBits(bytes[i], 8);
    }

    var capacityBits = spec.dataCodewords * 8;
    var terminatorLen = Math.min(4, capacityBits - bits.length);
    pushBits(0, terminatorLen);

    while (bits.length % 8 !== 0) {
      bits.push(0);
    }

    var padBytes = [0xec, 0x11];
    var padIdx = 0;
    while (bits.length < capacityBits) {
      pushBits(padBytes[padIdx % 2], 8);
      padIdx += 1;
    }

    var codewords = [];
    for (var j = 0; j < bits.length; j += 8) {
      var val = 0;
      for (var k = 0; k < 8; k += 1) {
        val = (val << 1) | bits[j + k];
      }
      codewords.push(val);
    }
    return codewords;
  }

  function buildFinalBitStream(dataCodewords, spec) {
    var dataBlocks = [];
    var ecBlocks = [];
    var offset = 0;
    for (var b = 0; b < spec.blocks.length; b += 1) {
      var len = spec.blocks[b];
      var slice = dataCodewords.slice(offset, offset + len);
      offset += len;
      dataBlocks.push(slice);
      ecBlocks.push(rsComputeEc(slice, spec.ecPerBlock));
    }

    var interleaved = [];
    var maxDataLen = Math.max.apply(null, spec.blocks);
    for (var i = 0; i < maxDataLen; i += 1) {
      for (var db = 0; db < dataBlocks.length; db += 1) {
        if (i < dataBlocks[db].length) interleaved.push(dataBlocks[db][i]);
      }
    }
    for (var e = 0; e < spec.ecPerBlock; e += 1) {
      for (var eb = 0; eb < ecBlocks.length; eb += 1) {
        interleaved.push(ecBlocks[eb][e]);
      }
    }

    var finalBits = [];
    for (var c = 0; c < interleaved.length; c += 1) {
      for (var bit = 7; bit >= 0; bit -= 1) {
        finalBits.push((interleaved[c] >> bit) & 1);
      }
    }
    // Remainder bits for V2..V6 = 7
    if (spec.version >= 2) {
      for (var r = 0; r < 7; r += 1) finalBits.push(0);
    }
    return finalBits;
  }

  function createEmptyMatrix(size) {
    var modules = new Array(size);
    var isFunction = new Array(size);
    for (var r = 0; r < size; r += 1) {
      modules[r] = new Uint8Array(size);
      isFunction[r] = new Uint8Array(size);
    }
    return { size: size, modules: modules, isFunction: isFunction };
  }

  function setFn(mat, r, c, dark) {
    if (r < 0 || c < 0 || r >= mat.size || c >= mat.size) return;
    mat.modules[r][c] = dark ? 1 : 0;
    mat.isFunction[r][c] = 1;
  }

  function drawFinder(mat, topR, leftC) {
    for (var dr = -1; dr <= 7; dr += 1) {
      for (var dc = -1; dc <= 7; dc += 1) {
        var r = topR + dr;
        var c = leftC + dc;
        if (r < 0 || c < 0 || r >= mat.size || c >= mat.size) continue;
        var isBorder = dr === 0 || dr === 6 || dc === 0 || dc === 6;
        var isCenter = dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4;
        var isSeparator = dr === -1 || dr === 7 || dc === -1 || dc === 7;
        setFn(mat, r, c, !isSeparator && (isBorder || isCenter));
      }
    }
  }

  function drawAlignment(mat, centerR, centerC) {
    for (var dr = -2; dr <= 2; dr += 1) {
      for (var dc = -2; dc <= 2; dc += 1) {
        var dist = Math.max(Math.abs(dr), Math.abs(dc));
        setFn(mat, centerR + dr, centerC + dc, dist !== 1);
      }
    }
  }

  function drawFunctionPatterns(mat, spec) {
    var size = spec.size;
    drawFinder(mat, 0, 0);
    drawFinder(mat, 0, size - 7);
    drawFinder(mat, size - 7, 0);

    for (var i = 8; i < size - 8; i += 1) {
      setFn(mat, 6, i, i % 2 === 0);
      setFn(mat, i, 6, i % 2 === 0);
    }

    if (spec.align.length >= 2) {
      for (var a = 0; a < spec.align.length; a += 1) {
        for (var b = 0; b < spec.align.length; b += 1) {
          var r = spec.align[a];
          var c = spec.align[b];
          var overlapsCorner =
            (r < 9 && c < 9) || (r < 9 && c > size - 10) || (r > size - 10 && c < 9);
          if (!overlapsCorner) {
            drawAlignment(mat, r, c);
          }
        }
      }
    }

    // Reserve format areas + dark module
    for (var f = 0; f < 9; f += 1) {
      if (f !== 6) {
        setFn(mat, 8, f, 0);
        setFn(mat, f, 8, 0);
      }
    }
    for (var k = 0; k < 8; k += 1) {
      setFn(mat, 8, size - 1 - k, 0);
    }
    for (var m = 0; m < 7; m += 1) {
      setFn(mat, size - 1 - m, 8, 0);
    }
    setFn(mat, size - 8, 8, 1);
  }

  function drawCodewords(mat, bits) {
    var size = mat.size;
    var bitIdx = 0;
    var up = true;
    for (var right = size - 1; right >= 1; right -= 2) {
      if (right === 6) right = 5;
      for (var step = 0; step < size; step += 1) {
        var r = up ? size - 1 - step : step;
        for (var lr = 0; lr < 2; lr += 1) {
          var c = right - lr;
          if (!mat.isFunction[r][c]) {
            var bit = bitIdx < bits.length ? bits[bitIdx] : 0;
            bitIdx += 1;
            mat.modules[r][c] = bit;
          }
        }
      }
      up = !up;
    }
  }

  function applyMask(baseModules, isFunction, maskIdx) {
    var size = baseModules.length;
    var out = new Array(size);
    for (var r = 0; r < size; r += 1) {
      out[r] = new Uint8Array(baseModules[r]);
      for (var c = 0; c < size; c += 1) {
        if (isFunction[r][c]) continue;
        var invert = false;
        switch (maskIdx) {
          case 0: invert = (r + c) % 2 === 0; break;
          case 1: invert = r % 2 === 0; break;
          case 2: invert = c % 3 === 0; break;
          case 3: invert = (r + c) % 3 === 0; break;
          case 4: invert = (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0; break;
          case 5: invert = ((r * c) % 2) + ((r * c) % 3) === 0; break;
          case 6: invert = (((r * c) % 2) + ((r * c) % 3)) % 2 === 0; break;
          case 7: invert = (((r + c) % 2) + ((r * c) % 3)) % 2 === 0; break;
        }
        if (invert) out[r][c] ^= 1;
      }
    }
    return out;
  }

  function writeFormatBits(modules, maskIdx) {
    var size = modules.length;
    var data = FORMAT_BITS_L[maskIdx];
    for (var i = 0; i < 15; i += 1) {
      var bit = (data >> i) & 1;
      if (i < 6) modules[i][8] = bit;
      else if (i < 8) modules[i + 1][8] = bit;
      else modules[size - 15 + i][8] = bit;

      if (i < 8) modules[8][size - 1 - i] = bit;
      else if (i < 9) modules[8][15 - i] = bit;
      else modules[8][14 - i] = bit;
    }
    modules[size - 8][8] = 1;
  }

  function computePenalty(modules) {
    var size = modules.length;
    var score = 0;

    // Rule 1 & Rule 3 along rows and columns
    function scanLine(getVal) {
      var runColor = getVal(0);
      var runLen = 1;
      for (var i = 1; i < size; i += 1) {
        var v = getVal(i);
        if (v === runColor) {
          runLen += 1;
        } else {
          if (runLen >= 5) score += 3 + (runLen - 5);
          runColor = v;
          runLen = 1;
        }
      }
      if (runLen >= 5) score += 3 + (runLen - 5);

      for (var j = 0; j <= size - 11; j += 1) {
        var p1 =
          getVal(j) === 1 && getVal(j + 1) === 0 && getVal(j + 2) === 1 && getVal(j + 3) === 1 &&
          getVal(j + 4) === 1 && getVal(j + 5) === 0 && getVal(j + 6) === 1 && getVal(j + 7) === 0 &&
          getVal(j + 8) === 0 && getVal(j + 9) === 0 && getVal(j + 10) === 0;
        var p2 =
          getVal(j) === 0 && getVal(j + 1) === 0 && getVal(j + 2) === 0 && getVal(j + 3) === 0 &&
          getVal(j + 4) === 1 && getVal(j + 5) === 0 && getVal(j + 6) === 1 && getVal(j + 7) === 1 &&
          getVal(j + 8) === 1 && getVal(j + 9) === 0 && getVal(j + 10) === 1;
        if (p1 || p2) score += 40;
      }
    }

    for (var r = 0; r < size; r += 1) {
      scanLine(function (c) { return modules[r][c]; });
      scanLine(function (c) { return modules[c][r]; });
    }

    // Rule 2: 2x2 same-color blocks
    var darkCount = 0;
    for (var y = 0; y < size; y += 1) {
      for (var x = 0; x < size; x += 1) {
        var val = modules[y][x];
        if (val) darkCount += 1;
        if (y < size - 1 && x < size - 1) {
          if (val === modules[y][x + 1] && val === modules[y + 1][x] && val === modules[y + 1][x + 1]) {
            score += 3;
          }
        }
      }
    }

    // Rule 4: dark/light balance
    var pct = (darkCount * 100) / (size * size);
    var prev5 = Math.floor(pct / 5) * 5;
    var next5 = prev5 + 5;
    score += Math.min(Math.abs(prev5 - 50) / 5, Math.abs(next5 - 50) / 5) * 10;
    return score;
  }

  /**
   * Encodes arbitrary string into a real scannable ISO/IEC 18004 QR matrix.
   * Returns { version, size, mask, modules: number[][] }.
   */
  function encodeQrMatrix(text) {
    var payload = String(text == null ? '' : text);
    var bytes = toUtf8Bytes(payload);
    if (bytes.length > 134) {
      bytes = bytes.slice(0, 134);
    }
    var spec = selectVersion(bytes.length) || VERSION_SPECS[6];
    var dataCw = encodeDataBits(bytes, spec);
    var bits = buildFinalBitStream(dataCw, spec);

    var base = createEmptyMatrix(spec.size);
    drawFunctionPatterns(base, spec);
    drawCodewords(base, bits);

    var bestMask = 0;
    var bestPenalty = Infinity;
    var bestModules = null;

    for (var m = 0; m < 8; m += 1) {
      var masked = applyMask(base.modules, base.isFunction, m);
      writeFormatBits(masked, m);
      var penalty = computePenalty(masked);
      if (penalty < bestPenalty) {
        bestPenalty = penalty;
        bestMask = m;
        bestModules = masked;
      }
    }

    return {
      version: spec.version,
      size: spec.size,
      mask: bestMask,
      modules: bestModules
    };
  }

  function renderQrSvg(text, sizePx) {
    var px = Number(sizePx || 112);
    var qr = encodeQrMatrix(text);
    var quiet = 2;
    var vb = qr.size + quiet * 2;
    var paths = [];

    for (var r = 0; r < qr.size; r += 1) {
      for (var c = 0; c < qr.size; c += 1) {
        if (qr.modules[r][c]) {
          paths.push('M' + (c + quiet) + ',' + (r + quiet) + 'h1v1h-1z');
        }
      }
    }

    return (
      '<svg viewBox="0 0 ' + vb + ' ' + vb + '" width="' + px + '" height="' + px + '" ' +
      'shape-rendering="crispEdges" role="img" aria-label="Scannable QR Pass">' +
      '<rect width="' + vb + '" height="' + vb + '" fill="#ffffff" />' +
      '<path d="' + paths.join('') + '" fill="#0b1116" />' +
      '</svg>'
    );
  }

  TurfGrid.qr = {
    encodeQrMatrix: encodeQrMatrix,
    renderQrSvg: renderQrSvg
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = TurfGrid.qr;
  }
})(typeof window !== 'undefined' ? window : globalThis);
