// Command assign-project-owner gives a user the Owner role in a project whose Owners can no longer
// act, for example because an Authentik administrator deleted the account of its only Owner
// (docs/internal/architecture/iam/project-roles.md#ownership). Taramisu has no application-wide admin
// role, so operators run it on request (deploy/README.md):
//
//	assign-project-owner -project <project id> -email <email of the new Owner> -operator <your name>
//
// The new Owner needs an active Authentik account with this email address. The command reads
// DATABASE_URL, AUTHENTIK_API_URL, and AUTHENTIK_API_TOKEN, like the API. The audit history records
// the change with the new Owner as the actor and the operator who ran it.
package main

import (
	"context"
	"errors"
	"flag"
	"fmt"
	"io"
	"log/slog"
	"net/mail"
	"os"
	"regexp"

	"github.com/jackc/pgx/v5/pgtype"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/thi-taramisu/taramisu/backend/internal/auth"
	"github.com/thi-taramisu/taramisu/backend/internal/db"
	"github.com/thi-taramisu/taramisu/backend/internal/logging"
)

// validOperator limits the operator to a name or user name that fits safely into the audit history,
// like restore-project.
var validOperator = regexp.MustCompile(`^[A-Za-z0-9._@-]{1,64}$`)

// errUsage is returned for wrong arguments, after the reason and the usage were written to stderr.
var errUsage = errors.New("wrong arguments")

func main() {
	// The audit line of the change is JSON, like the API's; a one-off command needs no Sentry.
	slog.SetDefault(slog.New(logging.NewHandler(os.Stderr, slog.LevelInfo)))
	env := environment{
		databaseURL:    os.Getenv("DATABASE_URL"),
		authentikURL:   os.Getenv("AUTHENTIK_API_URL"),
		authentikToken: os.Getenv("AUTHENTIK_API_TOKEN"),
	}
	err := run(context.Background(), os.Args[1:], env, os.Stdout, os.Stderr)
	switch {
	case err == nil, errors.Is(err, flag.ErrHelp):
	case errors.Is(err, errUsage):
		os.Exit(2)
	default:
		fmt.Fprintln(os.Stderr, "assign-project-owner:", err)
		os.Exit(1)
	}
}

type environment struct {
	databaseURL, authentikURL, authentikToken string
}

type arguments struct {
	projectID pgtype.UUID
	email     string
	operator  string
}

func run(ctx context.Context, args []string, env environment, stdout, stderr io.Writer) error {
	a, err := parseArgs(args, stderr)
	if err != nil {
		return err
	}
	if env.databaseURL == "" {
		return errors.New("DATABASE_URL is required")
	}
	directory, err := auth.NewDirectoryResolver(auth.DirectoryConfig{BaseURL: env.authentikURL, Token: env.authentikToken})
	if err != nil {
		return err
	}
	pool, err := pgxpool.New(ctx, env.databaseURL)
	if err != nil {
		return err
	}
	defer pool.Close()
	return assign(ctx, directory, db.NewStore(pool), a, stdout)
}

func parseArgs(args []string, stderr io.Writer) (a arguments, err error) {
	flags := flag.NewFlagSet("assign-project-owner", flag.ContinueOnError)
	flags.SetOutput(stderr)
	project := flags.String("project", "", "ID of the project")
	flags.StringVar(&a.email, "email", "", "email address of the active Authentik account that becomes Owner")
	flags.StringVar(&a.operator, "operator", "", "your name or user name, recorded in the audit history as who made the change")
	if err := flags.Parse(args); err != nil {
		if errors.Is(err, flag.ErrHelp) {
			return a, err
		}
		return a, errUsage // the flag package has already written the reason
	}
	var wrong string
	switch {
	case flags.NArg() > 0:
		wrong = fmt.Sprintf("unexpected argument %q", flags.Arg(0))
	case a.projectID.Scan(*project) != nil || !a.projectID.Valid:
		wrong = fmt.Sprintf("-project must be a project ID (UUID): %q", *project)
	case !isEmailAddress(a.email):
		wrong = fmt.Sprintf("-email must be an email address: %q", a.email)
	case !validOperator.MatchString(a.operator):
		wrong = fmt.Sprintf("-operator must be your name or user name (letters, digits, . _ @ -, up to 64 characters): %q", a.operator)
	default:
		return a, nil
	}
	_, _ = fmt.Fprintln(stderr, wrong)
	flags.Usage()
	return a, errUsage
}

// isEmailAddress reports whether s is a bare email address, without a display name.
func isEmailAddress(s string) bool {
	address, err := mail.ParseAddress(s)
	return err == nil && address.Address == s
}

type userFinder interface {
	FindActiveUserByEmail(ctx context.Context, email string) (auth.UserMetadata, error)
}

type ownerAssigner interface {
	AssignProjectOwner(ctx context.Context, projectID pgtype.UUID, userSubject, operator string) (bool, error)
}

func assign(ctx context.Context, users userFinder, store ownerAssigner, a arguments, stdout io.Writer) error {
	user, err := users.FindActiveUserByEmail(ctx, a.email)
	switch {
	case errors.Is(err, auth.ErrPrincipalNotFound):
		return fmt.Errorf("no active Authentik account with the email address %s", a.email)
	case errors.Is(err, auth.ErrAmbiguousEmail):
		return fmt.Errorf("several active Authentik accounts share the email address %s; fix this in Authentik first", a.email)
	case err != nil:
		return fmt.Errorf("find the Authentik account: %w", err)
	}
	changed, err := store.AssignProjectOwner(ctx, a.projectID, user.Subject, a.operator)
	switch {
	case errors.Is(err, db.ErrProjectNotFound):
		return fmt.Errorf("project %s does not exist or is marked as deleted; restore a deleted project first", a.projectID)
	case err != nil:
		return err
	case !changed:
		_, err = fmt.Fprintf(stdout, "%s already is an Owner of project %s\n", a.email, a.projectID)
	default:
		_, err = fmt.Fprintf(stdout, "%s is now an Owner of project %s\n", a.email, a.projectID)
	}
	return err
}
