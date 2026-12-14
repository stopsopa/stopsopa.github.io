<%# letters.tpl - .toUpperCase() of a value + iteration over a string 2 letters at a time. See letters.md %>
upper:       <%= word | upper %>
upper first: <%= word[:1] | upper %><%= word[1:] %>
<%# 1. custom filter of matcher (src/render.rs): string -> list of pieces of n characters %>
chunks:
<% for pair in word | chunks(2) %>
  <%= loop.index %>. <%= pair %> -> <%= pair | upper %>
<% endfor %>
<%# 2. pure Jinja: range with a step + slicing of the string %>
slicing:
<% for i in range(0, word | length, 2) %>
  [<%= i %>:<%= i + 2 %>] <%= word[i:i + 2] %>
<% endfor %>
<%# 3. pure Jinja: string -> list of characters -> batches of 2 -> join %>
batch:       <% for b in word | list | batch(2) %><%= b | join | upper %><% if not loop.last %>-<% endif %><% endfor %>

joined:      <%= word | chunks(2) | join(" ") %>
