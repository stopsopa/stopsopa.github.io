<%# loops.tpl - for over arrays and objects, loop variables, filters on lists. See loops.md %>
<% for user in users %>
<%= loop.index %>/<%= loop.length %> <%= user.name %><% if loop.first %> (first)<% endif %><% if loop.last %> (last)<% endif %>, row: <%= loop.cycle("odd", "even") %>
<% endfor %>

only active (for ... if):
<% for user in users if user.active %>
  - <%= user.name %>
<% endfor %>

for ... else (empty list):
<% for x in [] %>
  never
<% else %>
  list was empty
<% endfor %>

object (key, value) sorted by key:
<% for key, value in settings | dictsort %>
  <%= key %> = <%= value %>
<% endfor %>

object in the order of the json:
<% for key, value in settings | items %>
  <%= key %> = <%= value %>
<% endfor %>

nested (user -> roles):
<% for user in users %>
  <%= user.name %>: <% for role in user.roles %><%= role %><% if not loop.last %>, <% endif %><% endfor %>

<% endfor %>

filters on lists:
  names:          <%= users | map(attribute="name") | join(", ") %>
  active names:   <%= users | selectattr("active") | map(attribute="name") | join(", ") %>
  inactive count: <%= users | rejectattr("active") | list | length %>
  sorted by age:  <%= users | sort(attribute="age", reverse=true) | map(attribute="name") | join(", ") %>
  sum of ages:    <%= users | sum(attribute="age") %>
  unique roles:   <%= users | map(attribute="roles") | sum(start=[]) | unique | sort | join(", ") %>
  first / last:   <%= (users | first).name %> / <%= (users | last).name %>

groupby active:
<% for group in users | groupby("active") %>
  <%= group.grouper %>: <%= group.list | map(attribute="name") | join(", ") %>
<% endfor %>
