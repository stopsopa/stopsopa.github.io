<%# compose.tpl - one template rendering other templates, passing data down to them. See compose.md %>
<% import "partials/macros.tpl" as m %>
1. include + with: partials/user_card.tpl for every user, "user" and "options" (object) passed explicitly
<% for person in users %>
<% with user = person, options = {"title": "card " ~ loop.index, "show_address": person.address is defined} %>
<% include "partials/user_card.tpl" %>
<% endwith %>
<% endfor %>

2. macro with an array of objects + an array of strings (+ named argument)
<%= m.table(users, ["name", "age"], separator=" ; ") %>
3. macro with an array built in this template
<%= m.list("roles of " ~ users[0].name, users[0].roles, bullet="*") %>
4. recursive macro with a nested object from json
<%= m.tree(tree) %>
5. template defined in place (no file): a macro of this template, called with an object
<% macro badge(item) %>[<%= item.label | upper %>:<%= item.value %>]<% endmacro %>
<% for item in badges %><%= badge(item) %> <% endfor %>

6. other template rendered to a variable (set block), then changed with a filter
<% set card %><% with user = users[1], options = {"title": "captured", "show_address": false} %><% include "partials/user_card.tpl" %><% endwith %><% endset %>
<%= card | upper %>
