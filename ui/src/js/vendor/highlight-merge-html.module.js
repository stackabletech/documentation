// SPDX-License-Identifier: BSD-3-Clause
//
// Adapted from the HTML-merge plugin the highlight.js maintainers posted in
// https://github.com/highlightjs/highlight.js/issues/2889, which is the HTML merging
// highlight.js 10 did in core. Changes: per-element state in a WeakMap instead of one
// shared variable, and an anchored void-element pattern, so that <abbr> is not mistaken for <br>.
// Everything else is formatting and equivalent modern syntax.
//
// highlight.js 11 highlights only the text of a code block and drops any HTML in it.
// Asciidoctor puts callout markers in code blocks, and this plugin merges them back in.
//
// BSD 3-Clause License
//
// Copyright (c) 2006, Ivan Sagalaev.
// All rights reserved.
//
// Redistribution and use in source and binary forms, with or without
// modification, are permitted provided that the following conditions are met:
//
// * Redistributions of source code must retain the above copyright notice, this
//   list of conditions and the following disclaimer.
//
// * Redistributions in binary form must reproduce the above copyright notice,
//   this list of conditions and the following disclaimer in the documentation
//   and/or other materials provided with the distribution.
//
// * Neither the name of the copyright holder nor the names of its
//   contributors may be used to endorse or promote products derived from
//   this software without specific prior written permission.
//
// THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS"
// AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE
// IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE
// DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT HOLDER OR CONTRIBUTORS BE LIABLE
// FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL
// DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR
// SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER
// CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY,
// OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE
// OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.

const originalStreams = new WeakMap()

function escapeHTML(value) {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#x27;')
}

function tag(node) {
  return node.nodeName.toLowerCase()
}

function nodeStream(node) {
  const result = []
  ;(function _nodeStream(node, offset) {
    for (let child = node.firstChild; child; child = child.nextSibling) {
      if (child.nodeType === 3) {
        offset += child.nodeValue.length
      } else if (child.nodeType === 1) {
        result.push({ event: 'start', offset, node: child })
        offset = _nodeStream(child, offset)
        // Void elements get no end tag, which would otherwise double them in the output.
        if (!/^(br|hr|img|input)$/.test(tag(child))) {
          result.push({ event: 'stop', offset, node: child })
        }
      }
    }
    return offset
  })(node, 0)
  return result
}

function mergeStreams(original, highlighted, value) {
  let processed = 0
  let result = ''
  const nodeStack = []

  function selectStream() {
    if (!original.length || !highlighted.length) {
      return original.length ? original : highlighted
    }
    if (original[0].offset !== highlighted[0].offset) {
      return original[0].offset < highlighted[0].offset ? original : highlighted
    }
    // At the same offset the original markup opens first and closes last.
    return highlighted[0].event === 'start' ? original : highlighted
  }

  function open(node) {
    const attributeString = (attr) => ' ' + attr.nodeName + '="' + escapeHTML(attr.value) + '"'
    result += '<' + tag(node) + [].map.call(node.attributes, attributeString).join('') + '>'
  }

  function close(node) {
    result += '</' + tag(node) + '>'
  }

  function render(event) {
    ;(event.event === 'start' ? open : close)(event.node)
  }

  while (original.length || highlighted.length) {
    let stream = selectStream()
    result += escapeHTML(value.substring(processed, stream[0].offset))
    processed = stream[0].offset
    if (stream === original) {
      // Close the highlighted tags, render the original tags at this offset, then reopen them.
      nodeStack.reverse().forEach(close)
      do {
        render(stream.splice(0, 1)[0])
        stream = selectStream()
      } while (stream === original && stream.length && stream[0].offset === processed)
      nodeStack.reverse().forEach(open)
    } else {
      if (stream[0].event === 'start') {
        nodeStack.push(stream[0].node)
      } else {
        nodeStack.pop()
      }
      render(stream.splice(0, 1)[0])
    }
  }
  return result + escapeHTML(value.substring(processed))
}

export default {
  'before:highlightElement': ({ el }) => {
    originalStreams.set(el, nodeStream(el))
  },
  'after:highlightElement': ({ el, result, text }) => {
    const originalStream = originalStreams.get(el)
    originalStreams.delete(el)
    if (!originalStream || !originalStream.length) return
    const resultNode = el.ownerDocument.createElement('div')
    resultNode.innerHTML = result.value
    result.value = mergeStreams(originalStream, nodeStream(resultNode), text)
    el.innerHTML = result.value
  }
}
