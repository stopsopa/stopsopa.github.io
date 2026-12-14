<%# partials/macros.tpl - library of macros imported by compose.tpl. A macro is a function: it gets only what
    is passed to it as arguments (strings, numbers, arrays, objects), defaults are allowed %>
<% macro table(rows, columns, separator=" | ") %>
<%= columns | map("upper") | join(separator) %>
<% for row in rows %>
<% for column in columns %><%= row[column] %><% if not loop.last %><%= separator %><% endif %><% endfor %>

<% endfor %>
<% endmacro %>

<% macro list(title, items, bullet="-") %>
<%= title %>:
<% for item in items %>
  <%= bullet %> <%= item %>
<% endfor %>
<% endmacro %>

<% macro tree(node, depth=0) %>
<%= "  " * depth %><%= node.name %>
<% for child in node.children | default([]) %>
<%= tree(child, depth + 1) -%>
<% endfor %>
<% endmacro %>
